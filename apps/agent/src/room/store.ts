import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import {
  emptyBoard,
  type Activity,
  type AgentStatus,
  type Note,
  type Room,
  type RoomEvent,
  type TranscriptSegment,
} from '@openroom/shared'
import { boardOps, type BoardOpName, type OpResult } from './board-ops.ts'
import { layoutDiagram } from './layout.ts'

const shortId = () => randomUUID().slice(0, 8)

/**
 * In-memory rooms. One process, one meeting at a time is plenty for the video.
 * Swap for a real store (Postgres/LibSQL + pub/sub) if it ever needs to scale.
 */
class RoomStore {
  private rooms = new Map<string, Room>()
  private bus = new EventEmitter().setMaxListeners(0)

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
      createdAt: Date.now(),
    }
    this.rooms.set(room.id, room)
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
    const i = room.segments.findIndex(s => s.id === segment.id)
    if (i === -1) {
      // keep segments in spoken order: STT can finalize them out of order
      const at = room.segments.findIndex(s => s.startMs > segment.startMs)
      if (at === -1) room.segments.push(segment)
      else room.segments.splice(at, 0, segment)
    } else room.segments[i] = segment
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

    const activity: Activity = { id: shortId(), atMs: this.nowMs(room), text: result.text, target: result.target }
    room.activity.push(activity)
    this.emit(roomId, { type: 'activity', activity })
    return { ok: true, changed: true }
  }

  setStatus(roomId: string, status: AgentStatus) {
    const room = this.require(roomId)
    if (room.status === status) return
    room.status = status
    this.emit(roomId, { type: 'status', status })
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
  }
}

export const rooms = new RoomStore()
