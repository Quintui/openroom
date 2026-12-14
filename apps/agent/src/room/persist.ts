import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

/**
 * Meetings on disk, so boards survive a restart and old meetings stay
 * browsable. Two files per meeting:
 *
 *   rooms/<id>.json    the room: transcript, notes, board, Claude's activity and messages
 *   canvas/<id>.json   the tldraw document, with whatever people drew or moved
 *
 * Plain JSON in a directory: on Railway it's a volume mounted at /data
 * (OPENROOM_DATA_DIR), locally ./.data. Writes are coalesced (a meeting changes
 * many times a second while Claude draws) and atomic (write, then rename), so a
 * crash mid-write never leaves half a file.
 */

const DIR = resolve(process.env.OPENROOM_DATA_DIR ?? '.data')
const SAVE_MS = 1000

type Kind = 'rooms' | 'canvas'
const path = (kind: Kind, id: string) => join(DIR, kind, `${id}.json`)

for (const kind of ['rooms', 'canvas'] as const) mkdirSync(join(DIR, kind), { recursive: true })

const timers = new Map<string, NodeJS.Timeout>()

/** Save soon: `get` is called when the write happens, so it always writes the latest state. */
export function saveSoon(kind: Kind, id: string, get: () => unknown) {
  const key = `${kind}/${id}`
  if (timers.has(key)) return
  timers.set(
    key,
    setTimeout(() => {
      timers.delete(key)
      try {
        const data = get()
        if (data === undefined) return // deleted meanwhile
        const file = path(kind, id)
        writeFileSync(`${file}.tmp`, JSON.stringify(data))
        renameSync(`${file}.tmp`, file)
      } catch (err) {
        console.error(`[persist] could not save ${key}:`, err)
      }
    }, SAVE_MS),
  )
}

export function load<T>(kind: Kind, id: string): T | undefined {
  try {
    return JSON.parse(readFileSync(path(kind, id), 'utf8')) as T
  } catch {
    return undefined
  }
}

export function loadAll<T>(kind: Kind): T[] {
  const out: T[] = []
  for (const f of readdirSync(join(DIR, kind))) {
    if (!f.endsWith('.json')) continue
    const item = load<T>(kind, f.slice(0, -5))
    if (item) out.push(item)
  }
  return out
}

export function remove(id: string) {
  for (const kind of ['rooms', 'canvas'] as const) {
    clearTimeout(timers.get(`${kind}/${id}`))
    timers.delete(`${kind}/${id}`)
    rmSync(path(kind, id), { force: true })
  }
}

console.log(`[persist] meetings are saved in ${DIR}`)
