import { EventEmitter } from 'node:events'
import { randomUUID } from 'node:crypto'
import type {
  AgentStatus,
  Board,
  RailItem,
  Room,
  RoomEvent,
  TranscriptSegment,
} from '@openroom/shared'
import { layoutBoard } from './layout.ts'

/**
 * In-memory rooms. One process, one meeting at a time is plenty for the video.
 * Swap for a real store (Postgres/LibSQL + pub/sub) if it ever needs to scale.
 */
class RoomStore {
  private rooms = new Map<string, Room>()
  private bus = new EventEmitter().setMaxListeners(0)

  create(init: Pick<Room, 'title' | 'meetingUrl' | 'source'>): Room {
    const room: Room = {
      id: randomUUID().slice(0, 8),
      title: init.title,
      meetingUrl: init.meetingUrl,
      source: init.source,
      status: 'joining',
      participants: [],
      segments: [],
      rail: [],
      board: { title: init.title, nodes: [], edges: [] },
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

  addRail(roomId: string, item: Omit<RailItem, 'id' | 'createdAt'>): RailItem {
    const room = this.require(roomId)
    const full: RailItem = { ...item, id: randomUUID().slice(0, 8), createdAt: Date.now() }
    room.rail.push(full)
    this.emit(roomId, { type: 'rail', item: full })
    return full
  }

  /** Apply a change to the semantic board, re-run layout, broadcast the result. */
  async updateBoard(roomId: string, mutate: (board: Board) => void) {
    const room = this.require(roomId)
    mutate(room.board)
    room.board = await layoutBoard(room.board)
    this.emit(roomId, { type: 'board', board: room.board })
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

  private emit(roomId: string, event: RoomEvent) {
    this.bus.emit(roomId, event)
  }
}

export const rooms = new RoomStore()
