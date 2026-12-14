import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { z } from 'zod'
import { errorText } from '../log.ts'

/**
 * Meetings on disk, so boards survive a restart and old meetings stay
 * browsable. Two files per meeting:
 *
 *   rooms/<id>.json    the room: transcript, notes, board, Claude's activity and messages
 *   canvas/<id>.json   the tldraw document, with whatever people drew or moved
 *
 * Plain JSON in a directory: on Railway it's a volume mounted at /data
 * (OPENROOM_DATA_DIR), locally ./.data.
 *
 *   coalesced   a meeting changes many times a second while Claude draws: one write per second at most
 *   serialized  one write at a time per file, off the event loop (async), in order
 *   atomic      write a temp file, then rename, so a crash mid-write never leaves half a file
 *   validated   loads are parsed with the zod schema; a file that doesn't parse is
 *               moved aside as <id>.json.corrupt (and logged), never silently dropped
 *
 * Nothing happens at import: boot() calls createPersist(dir) once.
 */

export type Kind = 'rooms' | 'canvas'
export type Loaded<T> = { ok: true; value: T } | { ok: false; reason: 'missing' | 'corrupt' }

const SAVE_MS = 1000

export function createPersist(dir: string) {
  const root = resolve(dir)
  const path = (kind: Kind, id: string) => join(root, kind, `${id}.json`)
  for (const kind of ['rooms', 'canvas'] as const) mkdirSync(join(root, kind), { recursive: true })

  /** files waiting for their coalescing timer, with how to read their latest state */
  const pending = new Map<string, { timer: NodeJS.Timeout; kind: Kind; id: string; get: () => unknown }>()
  /** the last write (or delete) of each file; the next one waits for it */
  const chains = new Map<string, Promise<void>>()

  function enqueue(key: string, work: () => Promise<void>) {
    const next = (chains.get(key) ?? Promise.resolve()).then(work).catch(err => {
      console.error(`[persist] could not write ${key}:`, errorText(err))
    })
    chains.set(key, next)
    void next.finally(() => chains.get(key) === next && chains.delete(key))
    return next
  }

  function write(kind: Kind, id: string, get: () => unknown) {
    // read the state now, write it in order behind any earlier write of this file
    const data = get()
    if (data === undefined) return Promise.resolve() // deleted meanwhile
    const json = JSON.stringify(data)
    const file = path(kind, id)
    return enqueue(`${kind}/${id}`, async () => {
      await writeFile(`${file}.tmp`, json)
      await rename(`${file}.tmp`, file)
    })
  }

  return {
    dir: root,

    /** Save soon: `get` is called when the write happens, so it always writes the latest state. */
    saveSoon(kind: Kind, id: string, get: () => unknown) {
      const key = `${kind}/${id}`
      if (pending.has(key)) return
      const timer = setTimeout(() => {
        pending.delete(key)
        void write(kind, id, get)
      }, SAVE_MS)
      pending.set(key, { timer, kind, id, get })
    },

    /** Write everything that's waiting, now, and wait for every write to land (shutdown, eviction). */
    async flush(only?: { kind: Kind; id: string }) {
      for (const [key, p] of pending) {
        if (only && (p.kind !== only.kind || p.id !== only.id)) continue
        clearTimeout(p.timer)
        pending.delete(key)
        void write(p.kind, p.id, p.get)
      }
      await Promise.all(only ? [chains.get(`${only.kind}/${only.id}`)] : [...chains.values()])
    },

    /** Read one file and check it with `schema`. */
    load<S extends z.ZodType>(kind: Kind, id: string, schema: S): Loaded<z.output<S>> {
      const file = path(kind, id)
      let text: string
      try {
        text = readFileSync(file, 'utf8')
      } catch {
        return { ok: false, reason: 'missing' }
      }
      let parsed: ReturnType<S['safeParse']> | undefined
      try {
        parsed = schema.safeParse(JSON.parse(text)) as ReturnType<S['safeParse']>
      } catch {
        // not even JSON
      }
      if (parsed?.success) return { ok: true, value: parsed.data as z.output<S> }
      // keep the bytes for a human to look at, out of the way of the next load
      const aside = `${file}.corrupt-${Date.now()}`
      try {
        renameSync(file, aside)
      } catch {}
      console.error(`[persist] ${kind}/${id}.json didn't parse; moved it to ${aside}`)
      return { ok: false, reason: 'corrupt' }
    },

    /** Every file of a kind that parses (corrupt ones are moved aside by load). */
    loadAll<S extends z.ZodType>(kind: Kind, schema: S): z.output<S>[] {
      const out: z.output<S>[] = []
      for (const f of readdirSync(join(root, kind))) {
        if (!f.endsWith('.json')) continue
        const res = this.load(kind, f.slice(0, -'.json'.length), schema)
        if (res.ok) out.push(res.value)
      }
      return out
    },

    /** Delete a meeting's files, after any write already in flight. */
    remove(id: string) {
      for (const kind of ['rooms', 'canvas'] as const) {
        const key = `${kind}/${id}`
        clearTimeout(pending.get(key)?.timer)
        pending.delete(key)
        void enqueue(key, () => rm(path(kind, id), { force: true }))
      }
    },

    /** For /ready: can we still write to the data directory? */
    writable() {
      try {
        const probe = join(root, '.ready')
        writeFileSync(probe, String(Date.now()))
        return true
      } catch {
        return false
      }
    },
  }
}

export type Persist = ReturnType<typeof createPersist>
