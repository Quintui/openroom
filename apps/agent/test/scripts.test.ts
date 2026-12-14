import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

// mock.ts reads OPENROOM_SCRIPTS_DIR at import: point it at a temp folder
const dir = await vi.hoisted(async () => {
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const d = mkdtempSync(`${tmpdir()}/openroom-scripts-`)
  process.env.OPENROOM_SCRIPTS_DIR = d
  return d
})

const { loadScript, scriptFile } = await import('../src/meeting/mock.ts')

describe('meeting scripts', () => {
  it('finds a script in scripts/, then in scripts/local/', async () => {
    mkdirSync(path.join(dir, 'local'), { recursive: true })
    writeFileSync(path.join(dir, 'shared.json'), JSON.stringify([{ speaker: 'Anna', text: 'Hi' }]))
    writeFileSync(path.join(dir, 'local', 'mine.json'), JSON.stringify({ meetingDate: '2026-12-01', lines: [{ speaker: 'Ben', text: 'Yo' }] }))
    expect((await loadScript('shared')).lines[0].speaker).toBe('Anna')
    expect(await loadScript('mine')).toMatchObject({ meetingDate: '2026-12-01', lines: [{ speaker: 'Ben' }] })
    expect(scriptFile('mine', '.json')).toBe(path.join(dir, 'local', 'mine.json'))
    await expect(loadScript('nope')).rejects.toThrow('Unknown demo script')
    expect(() => scriptFile('../etc', '.json')).toThrow('Unknown demo script')
  })
})

describe('replay-room', () => {
  it('turns a saved meeting into a script with the real pauses and its day', () => {
    const data = mkdtempSync(`${tmpdir()}/openroom-data-`)
    mkdirSync(path.join(data, 'rooms'))
    const seg = (id: string, speaker: string, text: string, startMs: number, final = true) => ({ id, speaker, text, startMs, final })
    writeFileSync(
      path.join(data, 'rooms', 'abc123.json'),
      JSON.stringify({
        id: 'abc123',
        title: 'Planning',
        meetingDate: '2026-11-24',
        createdAt: Date.now(),
        // 4 words = 1.6 s of speech at 150 wpm
        segments: [
          seg('b', 'Ben', 'Then we ship Friday', 10_000),
          seg('a', 'Anna', 'We start on Monday', 0),
          seg('live:1', 'Ben', 'still talk', 11_000, false),
          seg('c', 'Anna', 'Fine', 200_000),
        ],
      }),
    )
    const name = `test-${process.pid}`
    const script = path.resolve(import.meta.dirname, '../scripts/replay-room.ts')
    const out = path.resolve(import.meta.dirname, '../scripts/local', `${name}.json`)
    try {
      execFileSync(process.execPath, ['--experimental-strip-types', '--no-warnings=ExperimentalWarning', script, 'abc123', '--name', name, '--data-dir', data])
      const written = JSON.parse(readFileSync(out, 'utf8'))
      expect(written.meetingDate).toBe('2026-11-24')
      expect(written.lines).toEqual([
        { speaker: 'Anna', text: 'We start on Monday', pauseMs: 8400 },
        { speaker: 'Ben', text: 'Then we ship Friday', pauseMs: 30_000 },
        { speaker: 'Anna', text: 'Fine' },
      ])
    } finally {
      rmSync(out, { force: true })
    }
  })
})
