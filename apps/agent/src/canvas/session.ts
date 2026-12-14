import { atom, type Signal } from '@tldraw/state'
import { Store, type RecordsDiff } from '@tldraw/store'
import { TLSyncClient, type TLSocketRoom } from '@tldraw/sync-core'
import { createTLSchema, type TLInstancePresence, type TLRecord, type TLStoreProps } from '@tldraw/tlschema'
import { Loopback } from './loopback.ts'

/**
 * Claude is a real sync client. It joins the canvas the way a browser does: a
 * store of its own that mirrors the room's document, a TLSyncClient that
 * keeps it in sync, and a socket (loopback.ts, in-process instead of a
 * WebSocket). Claude writes to its store and the client pushes the changes;
 * everyone else's changes arrive the same way theirs do.
 *
 * The session also keeps that connection alive: if the room rejects Claude
 * (a sync error), it starts over with a fresh store and client, a few times,
 * and says so when it gives up.
 */

// TLSyncClient paces its pushes with requestAnimationFrame, which Node doesn't have
const globals = globalThis as Record<string, unknown>
globals.requestAnimationFrame ??= (callback: (t: number) => void) => setTimeout(() => callback(performance.now()), 16)
globals.cancelAnimationFrame ??= (id: ReturnType<typeof setTimeout>) => clearTimeout(id)

export const schema = createTLSchema()

/** Claude's connection to the canvas, for the controller to read or log. */
export type CanvasConnection = 'connecting' | 'online' | 'reconnecting' | 'failed' | 'closed'

export type ClaudeStore = Store<TLRecord, TLStoreProps>

/** a few fresh starts if the room rejects Claude's session, then give up (and say so) */
const MAX_REJOINS = 5
/** time for the last writes to reach the room before Claude hangs up */
const GOODBYE_MS = 250

/** Claude has no editor: no assets to upload, no users to look up. */
const storeProps: TLStoreProps = {
  defaultName: '',
  assets: {
    upload: () => Promise.reject(new Error('Claude does not upload files')),
    resolve: () => null,
    remove: async () => {},
  },
  users: { currentUser: atom('claude user', null), resolve: () => atom('user', null) },
  onMount: () => {},
}

type Connected = { store: ClaudeStore; client: TLSyncClient<TLRecord, ClaudeStore>; socket: Loopback; stopListening: () => void }

export type SessionEvents = {
  /** Claude's store has the room's document (first time, or again after a fresh start) */
  joined(fresh: boolean): void
  /** the store was lost: what Claude knew about its shapes is stale */
  lost(): void
  /** changes that came from the room: people's edits, and echoes of Claude's own writes */
  remoteChanges(changes: RecordsDiff<TLRecord>): void
}

export class CanvasSession {
  private connected: Connected
  private state: CanvasConnection = 'connecting'
  private listeners = new Set<(state: CanvasConnection) => void>()
  private rejoins = 0
  private rejoinTimer: ReturnType<typeof setTimeout> | null = null
  private closed = false

  constructor(
    private socketRoom: TLSocketRoom<TLRecord>,
    private presence: Signal<TLInstancePresence | null>,
    private events: SessionEvents,
  ) {
    this.connected = this.join()
  }

  /** Claude's copy of the document. Write to it and the sync client pushes the change. */
  get store(): ClaudeStore {
    return this.connected.store
  }

  get connection(): CanvasConnection {
    return this.state
  }

  onConnectionChange(listener: (state: CanvasConnection) => void) {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  /** Stop listening now, hang up once the last writes are out. Safe to call twice. */
  close() {
    if (this.closed) return
    this.closed = true
    if (this.rejoinTimer) clearTimeout(this.rejoinTimer)
    const connected = this.connected
    connected.stopListening()
    setTimeout(() => this.hangUp(connected), GOODBYE_MS)
    this.setState('closed')
  }

  private join(): Connected {
    const store: ClaudeStore = new Store({ schema, props: storeProps })
    const socket = new Loopback(this.socketRoom, 'claude')
    const fresh = this.rejoins === 0
    const client = new TLSyncClient<TLRecord, ClaudeStore>({
      store,
      socket,
      presence: this.presence,
      presenceMode: atom('presence mode', 'full' as const),
      onLoad: () => this.events.joined(fresh),
      onAfterConnect: () => this.setState('online'),
      onSyncError: reason => this.rejected(reason),
    })
    const stopChanges = store.listen(({ changes }) => this.events.remoteChanges(changes), { source: 'remote', scope: 'document' })
    const stopStatus = socket.onStatusChange(event => {
      if (event.status === 'offline') this.setState(this.socketRoom.isClosed() ? 'closed' : 'reconnecting')
    })
    return {
      store,
      client,
      socket,
      stopListening: () => {
        stopChanges()
        stopStatus()
      },
    }
  }

  /** The room rejected Claude's session (a sync error): start over with a fresh one. */
  private rejected(reason: string) {
    console.error('[canvas] Claude lost the room:', reason)
    if (this.closed || this.rejoinTimer) return
    if (this.socketRoom.isClosed()) return this.setState('closed')
    if (++this.rejoins > MAX_REJOINS) {
      console.error(`[canvas] Claude gave up on the board after ${MAX_REJOINS} fresh starts`)
      return this.setState('failed')
    }
    this.setState('reconnecting')
    this.connected.stopListening()
    this.events.lost()
    this.rejoinTimer = setTimeout(
      () => {
        this.rejoinTimer = null
        if (this.closed) return
        this.hangUp(this.connected)
        this.connected = this.join()
      },
      1000 * 2 ** (this.rejoins - 1),
    )
  }

  private hangUp(connected: Connected) {
    connected.client.close()
    connected.socket.close()
  }

  private setState(state: CanvasConnection) {
    if (this.state === state || this.state === 'closed') return
    this.state = state
    for (const listener of this.listeners) listener(state)
  }
}
