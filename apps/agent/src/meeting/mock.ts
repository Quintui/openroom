import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { z } from 'zod'
import { env } from '../env.ts'
import { StartError, type MeetingCallbacks, type MeetingSource } from './types.ts'

/**
 * Replays a scripted meeting from apps/agent/scripts/<name>.json (or
 * scripts/local/<name>.json) at real pace.
 * Each line is first sent as a partial (half the words), then as final, like a
 * real streaming speech-to-text engine. Use it to develop without a call, and
 * for recording takes that are identical every time.
 *
 * A script is either a list of lines, or `{ meetingDate, lines }`: the day the
 * meeting is set on (YYYY-MM-DD), so the agents read "Thursday" in the week it
 * was said, not this week (see Room.meetingDate).
 */
export const ScriptLine = z.object({ speaker: z.string(), text: z.string(), pauseMs: z.number().optional() })
export type ScriptLine = z.infer<typeof ScriptLine>
export const MeetingScript = z.union([
  z.array(ScriptLine).transform(lines => ({ lines, meetingDate: undefined })),
  z.object({
    meetingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'meetingDate: YYYY-MM-DD').optional(),
    lines: z.array(ScriptLine),
  }),
])
export type MeetingScript = z.output<typeof MeetingScript>

/**
 * Found relative to this file once it's built, not to the working directory:
 * `mastra dev` runs it from src/meeting and `mastra build` bundles it into
 * .mastra/output, and both are two levels below apps/agent, so ../../scripts is
 * apps/agent/scripts in each. Moving this file or the build output changes
 * that; OPENROOM_SCRIPTS_DIR overrides it.
 */
export const SCRIPTS_DIR =
  env.OPENROOM_SCRIPTS_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../scripts')

/**
 * A script's file, by name only (the request schema allows [a-z0-9-], so never a path).
 * Looks in scripts/, then in scripts/local/: the gitignored folder where
 * `pnpm replay-room <roomId>` writes scripts made from saved meetings.
 */
export function scriptFile(name: string, suffix: '.json' | '.agent.json') {
  if (!/^[a-z0-9-]+$/.test(name)) throw new StartError('Unknown demo script')
  const file = path.join(SCRIPTS_DIR, `${name}${suffix}`)
  const local = path.join(SCRIPTS_DIR, 'local', `${name}${suffix}`)
  return !existsSync(file) && existsSync(local) ? local : file
}

/** Read and check a meeting script before anything is created for it. */
export async function loadScript(name = 'launch-planning'): Promise<MeetingScript> {
  let raw: unknown
  try {
    raw = JSON.parse(await readFile(scriptFile(name, '.json'), 'utf8'))
  } catch {
    throw new StartError('Unknown demo script')
  }
  const script = MeetingScript.safeParse(raw)
  if (!script.success) throw new StartError('That demo script is broken')
  return script.data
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
