import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import type { MeetingCallbacks, MeetingSource } from './types.ts'

/**
 * Replays a scripted meeting from apps/agent/scripts/<name>.json at real pace.
 * Each line is first sent as a partial (half the words), then as final, like a
 * real streaming speech-to-text engine. Use it to develop without a call, and
 * for recording takes that are identical every time.
 */
type ScriptLine = { speaker: string; text: string; pauseMs?: number }

export const SCRIPTS_DIR = process.env.OPENROOM_SCRIPTS_DIR
  ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../scripts')

export class MockMeeting implements MeetingSource {
  private stopped = false
  private timers = new Set<NodeJS.Timeout>()

  constructor(
    private cb: MeetingCallbacks,
    private opts: { script?: string; speed?: number } = {},
  ) {}

  async start() {
    const name = this.opts.script ?? 'launch-planning'
    const lines: ScriptLine[] = JSON.parse(
      await readFile(path.join(SCRIPTS_DIR, `${name}.json`), 'utf8'),
    )
    const speed = this.opts.speed ?? 1
    this.cb.onJoined()

    let t = 0
    let clock = 0
    lines.forEach((line, i) => {
      const words = line.text.split(' ')
      // ~150 words per minute, plus a pause between speakers
      const speakMs = (words.length / 150) * 60_000
      const id = `seg-${i}`
      const startMs = clock

      this.at(t + speakMs / 2 / speed, () =>
        this.cb.onSegment({
          id,
          speaker: line.speaker,
          text: words.slice(0, Math.ceil(words.length / 2)).join(' '),
          startMs,
          final: false,
        }),
      )
      this.at(t + speakMs / speed, () =>
        this.cb.onSegment({ id, speaker: line.speaker, text: line.text, startMs, final: true }),
      )
      const gap = speakMs + (line.pauseMs ?? 600)
      t += gap / speed
      clock += gap
    })
    this.at(t + 1000, () => this.cb.onEnded())
  }

  async postChat(text: string) {
    console.log(`[mock meet chat] ${text}`)
  }

  async stop() {
    this.stopped = true
    for (const timer of this.timers) clearTimeout(timer)
  }

  private at(ms: number, fn: () => void) {
    const timer = setTimeout(() => {
      this.timers.delete(timer)
      if (!this.stopped) fn()
    }, ms)
    this.timers.add(timer)
  }
}
