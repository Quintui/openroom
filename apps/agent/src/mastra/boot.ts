import type { Mastra } from '@mastra/core'
import { startCanvasServer } from '../canvas/server.ts'
import { env } from '../env.ts'
import { errorText, log } from '../log.ts'
import { liveControllers, reattachRoom } from '../room/controller.ts'
import { createPersist, type Persist } from '../room/persist.ts'
import { rooms } from '../room/store.ts'

/**
 * Start the app: the disk, saved meetings, the whiteboard socket, and a clean
 * shutdown. Called once from mastra/index.ts; importing any module does none
 * of this.
 */

let persist: Persist | undefined

export function boot(mastra: Mastra) {
  persist = createPersist(env.OPENROOM_DATA_DIR)
  console.log(`[persist] meetings are saved in ${persist.dir}`)

  // the shared whiteboard (tldraw sync), next to the API
  startCanvasServer(persist)

  // meetings saved before the last restart; live ones get their bot back, or end with a notice
  const live = rooms.load(persist)
  for (const room of live) void reattachRoom(mastra, room)

  // once per process, even across dev reloads of this module
  const g = globalThis as typeof globalThis & { __openroomSignals?: boolean }
  if (g.__openroomSignals) return
  g.__openroomSignals = true
  // One meeting's late async work failing must never take the other meetings down with it.
  process.on('unhandledRejection', err => console.error('[openroom] unhandled rejection', errorText(err)))
  process.once('SIGTERM', () => void shutdown('SIGTERM'))
  process.once('SIGINT', () => void shutdown('SIGINT'))
}

/**
 * A deploy or Ctrl-C: let bots leave the call (or stay, see OPENROOM_SHUTDOWN_BOTS),
 * write every pending room and canvas save, then exit. Bounded, so a provider
 * that doesn't answer can't hold the process.
 */
async function shutdown(signal: string) {
  log(undefined, 'server', { event: 'shutting down', signal, liveMeetings: liveControllers().length })
  const done = Promise.allSettled(liveControllers().map(c => c.shutdown())).then(() => persist?.flush())
  await Promise.race([done, new Promise(r => setTimeout(r, 8_000))])
  await persist?.flush().catch(() => {})
  process.exit(0)
}

/** For /ready. */
export const storageWritable = () => Boolean(persist?.writable())
