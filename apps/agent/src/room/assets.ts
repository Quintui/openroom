import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { env } from '../env.ts'

/**
 * Images people drop on the whiteboard. They're files next to the meeting,
 * not data URLs inside the tldraw document, so a screenshot doesn't ride along
 * in every canvas save and every browser's initial sync:
 *
 *   <data dir>/assets/<roomId>/<random>.<ext>
 *
 * The board stores only the URL (/api/rooms/<roomId>/assets/<file>, through
 * the web app, which checks the session and adds the agent token). Deleting
 * the meeting deletes its folder.
 */

export const MAX_ASSET_BYTES = 5 * 1024 * 1024

const TYPES = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' } as const
type Ext = keyof typeof TYPES

const ROOM_ID = /^[\w-]{1,64}$/
const FILE = /^[a-f0-9]{32}\.(png|jpg|gif|webp)$/

const folder = (roomId: string) => resolve(env.OPENROOM_DATA_DIR, 'assets', roomId)

/** What the bytes really are (never the declared type): PNG, JPEG, GIF or WebP, else nothing. */
function sniff(b: Uint8Array): Ext | undefined {
  const at = (i: number, ...bytes: number[]) => bytes.every((v, j) => b[i + j] === v)
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png'
  if (at(0, 0xff, 0xd8, 0xff)) return 'jpg'
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return 'gif' // GIF8
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'webp' // RIFF....WEBP
  return undefined
}

/**
 * Read a request body, giving up as soon as it passes `max` bytes (a missing
 * or lying Content-Length can't make us buffer more).
 */
export async function readCapped(body: ReadableStream<Uint8Array> | null, max: number) {
  if (!body) return { ok: true as const, bytes: new Uint8Array() }
  const chunks: Uint8Array[] = []
  let size = 0
  const reader = body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel().catch(() => {})
      return { ok: false as const }
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const c of chunks) {
    bytes.set(c, at)
    at += c.byteLength
  }
  return { ok: true as const, bytes }
}

/** Save an image for a meeting. Returns its file name, or why it was refused. */
export async function saveAsset(roomId: string, bytes: Uint8Array): Promise<{ file: string } | { error: string; status: 400 | 413 | 415 }> {
  if (!ROOM_ID.test(roomId)) return { error: 'Bad meeting id', status: 400 }
  if (!bytes.byteLength) return { error: 'The file is empty', status: 400 }
  if (bytes.byteLength > MAX_ASSET_BYTES) return { error: 'Images can be at most 5 MB', status: 413 }
  const ext = sniff(bytes)
  if (!ext) return { error: 'Only PNG, JPEG, GIF and WebP images can go on the board', status: 415 }
  const file = `${randomBytes(16).toString('hex')}.${ext}`
  await mkdir(folder(roomId), { recursive: true })
  await writeFile(join(folder(roomId), file), bytes, { flag: 'wx' })
  return { file }
}

/** One saved image, with its content type; undefined for a name that isn't one of ours or a file that's gone. */
export async function readAsset(roomId: string, file: string) {
  if (!ROOM_ID.test(roomId) || !FILE.test(file)) return undefined
  try {
    const bytes = await readFile(join(folder(roomId), file))
    return { bytes, type: TYPES[file.split('.').pop() as Ext] }
  } catch {
    return undefined
  }
}

/** A deleted meeting: its images go too. */
export async function deleteAssets(roomId: string) {
  if (!ROOM_ID.test(roomId)) return
  await rm(folder(roomId), { recursive: true, force: true })
}
