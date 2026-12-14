import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { z } from 'zod'
import { env } from '../env.ts'
import { StartError, type MeetingCallbacks, type MeetingSource } from './types.ts'

/**
 * Replays a scripted meeting from apps/agent/scripts/<name>.json at real pace.
 * Each line is first sent as a partial (half the words), then as final, like a
 * real streaming speech-to-text engine. Use it to develop without a call, and
 * for recording takes that are identical every time.
 */
const ScriptLine = z.object({ speaker: z.string(), text: z.string(), pauseMs: z.number().optional() })
type ScriptLine = z.infer<typeof ScriptLine>

/**
 * From src/meeting (dev) and from .mastra/output (the build) alike, the scripts
 * are two levels up; OPENROOM_SCRIPTS_DIR overrides it.
 */
export const SCRIPTS_DIR =
  env.OPENROOM_SCRIPTS_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../scripts')

/** A script's file, by name only (the request schema allows [a-z0-9-], so never a path). */
export function scriptFile(name: string, suffix: '.json' | '.agent.json') {
  if (!/^[a-z0-9-]+$/.test(name)) throw new StartError('Unknown demo script')
  return path.join(SCRIPTS_DIR, `${name}${suffix}`)
}

/** Read and check a meeting script before anything is created for it. */
export async function loadScript(name = 'launch-planning'): Promise<ScriptLine[]> {
  let raw: unknown
  try {
    raw = JSON.parse(await readFile(scriptFile(name, '.json'), 'utf8'))
  } catch {
    throw new StartError('Unknown demo script')
  }
  const lines = z.array(ScriptLine).safeParse(raw)
  if (!lines.success) throw new StartError('That demo script is broken')
  return lines.data
}

export class MockMeeting implements MeetingSource {
  private stopped = false
  private timers = new Set<NodeJS.Timeout>()

  constructor(
    private cb: MeetingCallbacks,
    private lines: ScriptLine[],
    private speed = 1,
  ) {}

  async start() {
    this.cb.onJoined()

    let t = 0
    let clock = 0
    this.lines.forEach((line, i) => {
      const words = line.text.split(' ')
      // ~150 words per minute, plus a pause between speakers
      const speakMs = (words.length / 150) * 60_000
      const id = `seg-${i}`
      const startMs = clock

      this.at(t + speakMs / 2 / this.speed, () =>
        this.cb.onSegment({
          id,
          speaker: line.speaker,
          text: words.slice(0, Math.ceil(words.length / 2)).join(' '),
          startMs,
          final: false,
        }),
      )
      this.at(t + speakMs / this.speed, () =>
        this.cb.onSegment({ id, speaker: line.speaker, text: line.text, startMs, final: true }),
      )
      const gap = speakMs + (line.pauseMs ?? 600)
      t += gap / this.speed
      clock += gap
    })
    this.at(t + 1000, () => this.cb.onEnded())
  }

  async postChat(text: string) {
    console.log(`[mock meet chat] ${text.slice(0, 120)}`)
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
