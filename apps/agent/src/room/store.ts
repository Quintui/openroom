import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import {
  emptyBoard,
  type Activity,
  type AgentStatus,
  type HelperState,
  type Note,
  type Room,
  type RoomEvent,
  type RoomSummary,
  type Suggestion,
  type TranscriptSegment,
} from '@openroom/shared'
import { boardOps, type BoardOpName, type OpResult } from './board-ops.ts'
import { layoutDiagram } from './layout.ts'
import { loadAll, remove, saveSoon } from './persist.ts'

const shortId = () => randomUUID().slice(0, 8)

/**
 * Rooms in memory, saved to disk on every change (room/persist.ts) and loaded
 * back when the server starts. One process is plenty for a team; swap for
 * Postgres + pub/sub if it ever needs more than one.
 */
class RoomStore {
  private rooms = new Map<string, Room>()
  private bus = new EventEmitter().setMaxListeners(0)

  /** Load saved meetings. One that was live when the server stopped can't resume: its bot is gone. */
  load() {
    for (const room of loadAll<Room>('rooms')) {
      room.suggestions ??= []
      room.helper = 'idle'
      if (room.status !== 'ended') {
        room.status = 'ended'
        room.notice = 'Stopped when the server restarted'
        this.save(room.id)
      }
      this.rooms.set(room.id, room)
    }
    if (this.rooms.size) console.log(`[persist] loaded ${this.rooms.size} meetings`)
  }

  /** Every meeting, newest first. */
  list(): RoomSummary[] {
    return [...this.rooms.values()]
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(r => ({
        id: r.id,
        title: r.title,
        source: r.source,
        status: r.status,
        createdAt: r.createdAt,
        durationMs: r.segments.findLast(s => s.final)?.startMs ?? 0,
        participants: r.participants,
        topics: r.board.topics.map(t => t.title),
        notes: r.notes.length,
        decisions: r.notes.filter(n => n.kind === 'decision').length,
        actions: r.notes.filter(n => n.kind === 'action').length,
      }))
  }

  delete(id: string) {
    this.rooms.delete(id)
    remove(id)
  }

  create(init: Pick<Room, 'title' | 'meetingUrl' | 'source' | 'agent'>): Room {
    const room: Room = {
      ...init,
      id: shortId(),
      status: 'joining',
      participants: [],
      segments: [],
      notes: [],
      board: emptyBoard(),
      activity: [],
      suggestions: [],
      helper: 'idle',
      createdAt: Date.now(),
    }
    this.rooms.set(room.id, room)
    this.save(room.id)
    return room
  }

  get(id: string): Room | undefined {
    return this.rooms.get(id)
  }

  require(id: string): Room {
    const room = this.rooms.get(id)
    if (!room) throw new Error(`Room ${id} not found`)
    return room
  }

  /** Insert or revise a transcript segment (STT engines revise partials). */
  upsertSegment(roomId: string, segment: TranscriptSegment) {
    const room = this.require(roomId)
    // keep segments in spoken order: STT can finalize them out of order, and a
    // live draft's start moves as it grows, so an update can move a segment
    const i = room.segments.findIndex(s => s.id === segment.id)
    if (i !== -1) room.segments.splice(i, 1)
    // an emptied live draft (the speaker paused) is just removed
    const gone = !segment.final && !segment.text
    const at = room.segments.findIndex(s => s.startMs > segment.startMs)
    if (!gone && at === -1) room.segments.push(segment)
    else if (!gone) room.segments.splice(at, 0, segment)
    if (!room.participants.includes(segment.speaker)) {
      room.participants.push(segment.speaker)
      this.emit(roomId, { type: 'participants', participants: room.participants })
    }
    this.emit(roomId, { type: 'segment', segment })
  }

  addNote(roomId: string, note: Omit<Note, 'id' | 'createdAt'>): Note {
    const room = this.require(roomId)
    const full: Note = { ...note, id: shortId(), createdAt: Date.now() }
    room.notes.push(full)
    this.emit(roomId, { type: 'note', note: full })
    return full
  }

  /**
   * Run one board op (a tool call from the slow loop, or a scripted step),
   * re-run the diagram layout if needed, broadcast, and log the activity.
   */
  async applyOp(roomId: string, name: BoardOpName, rawInput: unknown) {
    const room = this.require(roomId)
    const def = boardOps[name]
    const input = def.input.parse(rawInput)
    const apply = def.apply as (room: Room, input: unknown, nowMs: number) => OpResult
    const result = apply(room, input, this.nowMs(room))
    if (!result) return { ok: true, changed: false }

    if (result.target === 'diagram') room.board.diagram = layoutDiagram(room.board.diagram)
    if (result.notes) for (const note of result.notes) this.emit(roomId, { type: 'note', note })
    else this.emit(roomId, { type: 'board', board: room.board })

    const activity: Activity = {
      id: shortId(),
      atMs: this.nowMs(room),
      text: result.text,
      target: result.target,
      refs: result.refs ?? [],
    }
    room.activity.push(activity)
    this.emit(roomId, { type: 'activity', activity })
    return { ok: true, changed: true }
  }

  /** Claude chiming in as a teammate (see agents/teammate.ts). */
  addSuggestion(roomId: string, s: Omit<Suggestion, 'id' | 'createdAt' | 'atMs'>): Suggestion {
    const room = this.require(roomId)
    const full: Suggestion = { ...s, id: shortId(), atMs: this.nowMs(room), createdAt: Date.now() }
    room.suggestions.push(full)
    this.emit(roomId, { type: 'suggestion', suggestion: full })
    return full
  }

  setHelper(roomId: string, helper: HelperState) {
    const room = this.require(roomId)
    if (room.helper === helper) return
    room.helper = helper
    this.emit(roomId, { type: 'helper', helper })
  }

  setStatus(roomId: string, status: AgentStatus) {
    const room = this.require(roomId)
    if (room.status === status) return
    room.status = status
    this.emit(roomId, { type: 'status', status })
  }

  setNotice(roomId: string, notice?: string) {
    const room = this.require(roomId)
    if (room.notice === notice) return
    room.notice = notice
    this.emit(roomId, { type: 'notice', notice })
  }

  subscribe(roomId: string, listener: (event: RoomEvent) => void) {
    this.bus.on(roomId, listener)
    return () => this.bus.off(roomId, listener)
  }

  /** Meeting time "now": just after the newest final segment started. */
  private nowMs(room: Room) {
    const last = room.segments.findLast(s => s.final)
    return last ? last.startMs + 1 : 0
  }

  private emit(roomId: string, event: RoomEvent) {
    this.bus.emit(roomId, event)
    this.save(roomId)
  }

  private save(roomId: string) {
    saveSoon('rooms', roomId, () => this.rooms.get(roomId))
  }
}

export const rooms = new RoomStore()
