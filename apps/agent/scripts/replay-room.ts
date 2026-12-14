/**
 * Turn a saved meeting into a mock meeting script, so you can replay it
 * through the live agents as often as you like.
 *
 *   pnpm --filter @openroom/agent replay-room <roomId> [--name <name>] [--data-dir <dir>]
 *
 * Reads <data dir>/rooms/<roomId>.json (OPENROOM_DATA_DIR, else apps/agent/.data)
 * and writes apps/agent/scripts/local/<name>.json. That folder is gitignored:
 * real meetings never end up in the repo.
 *
 * Each line keeps the real gap to the next one: the mock source "speaks" a line
 * at ~150 words a minute, so pauseMs is the real gap minus that (never below 0,
 * and at most 30 s, so a long silence doesn't stall the replay).
 * The script keeps the meeting's day as meetingDate, so "Thursday" means the
 * Thursday of that week.
 *
 * Replay it: start a mock meeting with script <name> and agent 'live':
 *   POST /rooms { "source": "mock", "script": "<name>", "agent": "live", "speed": 3 }
 *
 * No dependencies on purpose: plain Node (22.6+ strips the types).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

type Segment = { id: string; speaker: string; text: string; startMs: number; final: boolean }
type SavedRoom = { id: string; title?: string; meetingDate?: string; createdAt?: number; segments?: Segment[] }

const WORDS_PER_MINUTE = 150 // what meeting/mock.ts speaks at
const MAX_PAUSE_MS = 30_000

const here = path.dirname(fileURLToPath(import.meta.url))
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { name: { type: 'string' }, 'data-dir': { type: 'string' } },
})
const roomId = positionals[0]
if (!roomId || !/^[\w-]+$/.test(roomId)) {
  console.error('Usage: pnpm --filter @openroom/agent replay-room <roomId> [--name <name>] [--data-dir <dir>]')
  process.exit(1)
}

const dataDir = path.resolve(values['data-dir'] ?? process.env.OPENROOM_DATA_DIR ?? path.join(here, '..', '.data'))
const file = path.join(dataDir, 'rooms', `${roomId}.json`)
let room: SavedRoom
try {
  room = JSON.parse(readFileSync(file, 'utf8'))
} catch {
  console.error(`No saved meeting at ${file}`)
  process.exit(1)
}

const segments = (room.segments ?? []).filter(s => s.final && s.text.trim()).sort((a, b) => a.startMs - b.startMs)
if (!segments.length) {
  console.error(`Meeting ${roomId} has no transcript to replay`)
  process.exit(1)
}

const speakMs = (text: string) => (text.trim().split(/\s+/).length / WORDS_PER_MINUTE) * 60_000
const lines = segments.map((s, i) => {
  const next = segments[i + 1]
  const line: { speaker: string; text: string; pauseMs?: number } = { speaker: s.speaker, text: s.text.trim() }
  if (next) line.pauseMs = Math.round(Math.min(MAX_PAUSE_MS, Math.max(0, next.startMs - s.startMs - speakMs(s.text))))
  return line
})

const day = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const meetingDate = room.meetingDate ?? (room.createdAt ? day(room.createdAt) : undefined)

const name = (values.name ?? `room-${roomId}`).toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 80)
const outDir = path.join(here, 'local')
mkdirSync(outDir, { recursive: true })
const out = path.join(outDir, `${name}.json`)
const script = { from: { roomId, title: room.title }, meetingDate, lines }
writeFileSync(out, `${JSON.stringify(script, null, 2)}\n`)

const realMs = segments.at(-1)!.startMs - segments[0].startMs
const replayMs = lines.reduce((sum, l) => sum + speakMs(l.text) + (l.pauseMs ?? 0), 0)
const min = (ms: number) => `${(ms / 60_000).toFixed(1)} min`
console.log(`Wrote ${path.relative(process.cwd(), out)}`)
console.log(`  ${lines.length} lines from "${room.title ?? roomId}"${meetingDate ? `, on ${meetingDate}` : ''}`)
console.log(`  real ${min(realMs)}, replay ${min(replayMs)} at speed 1`)
console.log(`Replay it: POST /rooms {"source":"mock","script":"${name}","agent":"live","speed":3}`)
