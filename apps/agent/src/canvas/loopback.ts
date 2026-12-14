import {
  TLSyncErrorCloseEventCode,
  type TLPersistentClientSocket,
  type TLSocketRoom,
  type TLSocketStatusChangeEvent,
  type WebSocketMinimal,
} from '@tldraw/sync-core'
import type { TLRecord } from '@tldraw/tlschema'

/**
 * Claude's connection to the canvas: an in-process socket pair. The sync room
 * gets an ordinary WebSocket (the room's end), Claude's sync client gets an
 * ordinary client socket (Claude's end). The messages are the same JSON a
 * browser sends over the network.
 *
 *   TLSyncClient (Claude) ── sendMessage ──────▶ RoomEnd ── 'message' ──▶ TLSocketRoom
 *                         ◀─ onReceiveMessage ── RoomEnd ◀── send ───────
 *
 * Like a browser's socket it can drop and come back:
 *   - the room closes Claude's session  → "offline", then a new session a second later
 *   - the sync client asks for a restart (it thinks the line is dead) → a new session now
 *   - the room rejects Claude (close code 4099) → "error": the sync client gives up,
 *     and ClaudeOnCanvas starts over with a fresh client
 */

/** A sync protocol message (connect, push, ping, data…). tldraw keeps the exact types internal. */
type Message = { type: string }
type ClientMessage = Message
type ServerMessage = Message
export type ClaudeSocket = TLPersistentClientSocket<ClientMessage, ServerMessage>

const RECONNECT_MS = 1000
const OPEN = 1
const CLOSED = 3

type Listener = (event: { data?: string }) => void
type EventType = 'message' | 'close' | 'error'

/** The room's end: what TLSocketRoom.handleSocketConnect expects from a WebSocket. */
class RoomEnd implements WebSocketMinimal {
  readyState = OPEN
  private listeners: Record<EventType, Set<Listener>> = { message: new Set(), close: new Set(), error: new Set() }

  constructor(
    private toClaude: (msg: ServerMessage) => void,
    private onClosedByRoom: (code?: number, reason?: string) => void,
  ) {}

  addEventListener(type: EventType, listener: Listener) {
    this.listeners[type].add(listener)
  }

  removeEventListener(type: EventType, listener: Listener) {
    this.listeners[type].delete(listener)
  }

  /** The room sends Claude a message. */
  send(data: string) {
    if (this.readyState !== OPEN) return
    const msg = JSON.parse(data) as ServerMessage
    queueMicrotask(() => {
      if (this.readyState === OPEN) this.toClaude(msg)
    })
  }

  /** The room ends Claude's session. */
  close(code?: number, reason?: string) {
    if (this.readyState === CLOSED) return
    this.shut()
    this.onClosedByRoom(code, reason)
  }

  /** Claude sends the room a message. */
  receive(data: string) {
    if (this.readyState !== OPEN) return
    for (const listener of this.listeners.message) listener({ data })
  }

  /** Claude hangs up. */
  hangUp() {
    if (this.readyState !== CLOSED) this.shut()
  }

  private shut() {
    this.readyState = CLOSED
    for (const listener of this.listeners.close) listener({})
  }
}

/** Claude's end: what TLSyncClient expects from a client socket. */
export class Loopback implements ClaudeSocket {
  connectionStatus: ClaudeSocket['connectionStatus'] = 'offline'
  private end: RoomEnd | null = null
  private sessions = 0
  private messageListeners = new Set<(msg: ServerMessage) => void>()
  private statusListeners = new Set<(event: TLSocketStatusChangeEvent) => void>()
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private closed = false

  constructor(
    private room: TLSocketRoom<TLRecord>,
    private name: string,
  ) {
    this.open()
  }

  sendMessage(msg: ClientMessage) {
    const end = this.end
    // offline: dropped, like a closed WebSocket (the sync client resyncs when it reconnects)
    if (!end) return
    const data = JSON.stringify(msg)
    queueMicrotask(() => end.receive(data))
  }

  onReceiveMessage(listener: (msg: ServerMessage) => void) {
    this.messageListeners.add(listener)
    return () => void this.messageListeners.delete(listener)
  }

  onStatusChange(listener: (event: TLSocketStatusChangeEvent) => void) {
    this.statusListeners.add(listener)
    return () => void this.statusListeners.delete(listener)
  }

  /** The sync client thinks the line is dead: hang up and dial again. */
  restart() {
    if (this.closed) return
    this.hangUp()
    this.setStatus({ status: 'offline' })
    queueMicrotask(() => this.open())
  }

  /** Hang up for good. Safe to call more than once. */
  close() {
    this.closed = true
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    this.reconnectTimer = null
    this.hangUp()
    this.connectionStatus = 'offline'
  }

  private open() {
    if (this.closed || this.end || this.room.isClosed()) return
    const end: RoomEnd = new RoomEnd(
      msg => {
        if (this.end === end) for (const listener of this.messageListeners) listener(msg)
      },
      (code, reason) => this.closedByRoom(end, code, reason),
    )
    this.end = end
    this.room.handleSocketConnect({ sessionId: `${this.name}-${++this.sessions}`, socket: end })
    this.setStatus({ status: 'online' })
  }

  private closedByRoom(end: RoomEnd, code?: number, reason?: string) {
    if (end !== this.end) return
    this.end = null
    if (code === TLSyncErrorCloseEventCode) {
      this.setStatus({ status: 'error', reason: reason ?? 'UNKNOWN_ERROR' })
      return
    }
    this.setStatus({ status: 'offline' })
    if (this.closed || this.room.isClosed()) return
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.open()
    }, RECONNECT_MS)
  }

  private hangUp() {
    const end = this.end
    this.end = null
    end?.hangUp()
  }

  private setStatus(event: TLSocketStatusChangeEvent) {
    this.connectionStatus = event.status
    for (const listener of this.statusListeners) listener(event)
  }
}
