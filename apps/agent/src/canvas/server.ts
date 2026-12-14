import { TLSocketRoom, type RoomSnapshot } from '@tldraw/sync-core'
import type { TLRecord } from '@tldraw/tlschema'
import { WebSocketServer } from 'ws'
import { readCookie, SESSION_COOKIE, sessionToken } from '@openroom/shared'
import { load, saveSoon } from '../room/persist.ts'
import { rooms } from '../room/store.ts'
import { ClaudeOnCanvas, schema } from './claude.ts'

/**
 * The shared whiteboard: one tldraw sync room per meeting, served over
 * WebSocket at ws://<host>:4112/connect/<roomId> (browsers reach it through the
 * web app's /sync path). Every browser joins it with
 * useSync, and so does Claude (in-process), so everyone edits one canvas.
 *
 * Each document is saved to disk as it changes (room/persist.ts) and loaded
 * again when someone opens an old meeting, with what people drew or moved.
 */

type Canvas = { socketRoom: TLSocketRoom<TLRecord>; claude?: ClaudeOnCanvas; off: () => void }

// survives Mastra's dev reloads (the port can only be bound once)
const g = globalThis as typeof globalThis & { __openroomCanvas?: { wss: WebSocketServer; canvases: Map<string, Canvas> } }

export const SYNC_PORT = Number(process.env.SYNC_PORT ?? 4112)

function state() {
  if (g.__openroomCanvas) return g.__openroomCanvas
  const canvases = new Map<string, Canvas>()
  const wss = new WebSocketServer({ port: SYNC_PORT })
  // with a team password, only signed-in browsers may join (the web app forwards their cookie)
  const password = process.env.TEAM_PASSWORD
  const token = password ? sessionToken(password) : null
  wss.on('connection', async (ws, req) => {
    if (token && readCookie(req.headers.cookie, SESSION_COOKIE) !== (await token)) {
      ws.close(4401, 'Sign in first')
      return
    }
    const url = new URL(req.url ?? '/', 'http://localhost')
    const roomId = url.pathname.match(/^\/connect\/([\w-]+)$/)?.[1]
    const sessionId = url.searchParams.get('sessionId')
    // a saved meeting's board opens on first visit
    const canvas = roomId && rooms.get(roomId) ? openCanvas(roomId) : undefined
    if (!canvas || !sessionId) {
      ws.close(4404, 'No such room')
      return
    }
    canvas.socketRoom.handleSocketConnect({ sessionId, socket: ws as any })
  })
  wss.on('listening', () => console.log(`[canvas] tldraw sync on ws://localhost:${SYNC_PORT}`))
  wss.on('error', err => console.error('[canvas] sync server error:', err))
  g.__openroomCanvas = { wss, canvases }
  return g.__openroomCanvas
}

export function startCanvasServer() {
  state()
}

/**
 * Open the meeting's canvas (from disk if it was saved) and, while the meeting
 * is live, put Claude on it; it redraws as the room changes. A finished
 * meeting's saved board opens as people left it, without Claude.
 */
export function openCanvas(roomId: string) {
  const { canvases } = state()
  const existing = canvases.get(roomId)
  if (existing) return existing

  const saved = load<RoomSnapshot>('canvas', roomId)
  const socketRoom: TLSocketRoom<TLRecord> = new TLSocketRoom<TLRecord>({
    schema,
    initialSnapshot: saved,
    // (a deleted meeting's canvas fires one last change as it closes: don't write it back)
    onDataChange: () => saveSoon('canvas', roomId, () => (rooms.get(roomId) ? socketRoom.getCurrentSnapshot() : undefined)),
  })
  if (saved && rooms.get(roomId)?.status === 'ended') {
    const canvas: Canvas = { socketRoom, off: () => {} }
    canvases.set(roomId, canvas)
    return canvas
  }
  const claude = new ClaudeOnCanvas(socketRoom)

  // coalesce bursts of room events into one redraw
  let queued = false
  const redraw = () => {
    if (queued) return
    queued = true
    setTimeout(() => {
      queued = false
      const room = rooms.get(roomId)
      if (room) claude.render(room)
    }, 0)
  }
  const off = rooms.subscribe(roomId, event => {
    if (event.type === 'status') claude.setStatus(event.status)
    else if (event.type === 'note' || event.type === 'board') redraw()
  })
  redraw()

  const canvas = { socketRoom, claude, off }
  canvases.set(roomId, canvas)
  return canvas
}

/** A deleted meeting: drop its canvas and disconnect anyone still on it. */
export function closeCanvas(roomId: string) {
  const canvas = g.__openroomCanvas?.canvases.get(roomId)
  if (!canvas) return
  canvas.off()
  canvas.claude?.close()
  canvas.socketRoom.close()
  g.__openroomCanvas!.canvases.delete(roomId)
}
