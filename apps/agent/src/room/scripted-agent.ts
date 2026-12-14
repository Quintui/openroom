import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import { NoteKind, SuggestionKind, type TranscriptSegment } from '@openroom/shared'
import { findQuote } from '../loops/highlighter.ts'
import { scriptFile } from '../meeting/mock.ts'
import { StartError } from '../meeting/types.ts'
import { boardOps, type BoardOpName } from './board-ops.ts'
import { rooms } from './store.ts'

/**
 * A recorded agent run for a mock meeting (scripts/<name>.agent.json). It goes
 * through the same store calls as the live loops, with the same status changes,
 * so the board builds up exactly like a live run, and identically every take.
 * Used when a room asks for agent: 'scripted' ("Recorded Claude" on the home
 * page), or when there's no ANTHROPIC_API_KEY. All three agents are in it:
 * the highlighter's notes, the board agent's ops, the teammate's messages.
 */

const ScriptNote = z.object({
  ref: z.string().optional(),
  kind: NoteKind,
  text: z.string(),
  quote: z.string(),
  owner: z.string().optional(),
  due: z.string().optional(),
  value: z.string().optional(),
})
const ScriptSuggestion = z.object({
  kind: SuggestionKind,
  title: z.string(),
  text: z.string(),
  segmentIds: z.array(z.string()).default([]),
})
const OpName = z.enum(Object.keys(boardOps) as [BoardOpName, ...BoardOpName[]])
const Step = z.object({
  at: z.string(),
  notes: z.array(ScriptNote).optional(),
  ops: z.array(z.tuple([OpName, z.record(z.string(), z.unknown())])).optional(),
  /** what the teammate says in the panel (no sources: a recording can't show a search it didn't run) */
  suggestions: z.array(ScriptSuggestion).optional(),
})
type Step = z.infer<typeof Step>
const AgentScript = z.object({ steps: z.array(Step) })

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

export class ScriptedAgent {
  private refs = new Map<string, string>()
  private queue: Promise<void> = Promise.resolve()

  private constructor(
    private roomId: string,
    private steps: Map<string, Step>,
    private speed: number,
  ) {}

  /** Read and check the recorded run before the meeting is created. */
  static async load(script = 'launch-planning') {
    let raw: unknown
    try {
      raw = JSON.parse(await readFile(scriptFile(script, '.agent.json'), 'utf8'))
    } catch {
      throw new StartError('This demo has no recorded agent run')
    }
    const parsed = AgentScript.safeParse(raw)
    if (!parsed.success) throw new StartError('The recorded agent run for this demo is broken')
    const steps = new Map(parsed.data.steps.map(step => [step.at, step]))
    return (roomId: string, speed = 1) => new ScriptedAgent(roomId, steps, speed)
  }

  /** Resolves when every queued step has run. */
  drain() {
    return this.queue
  }

  /** Call for every final segment. */
  onFinal(segment: TranscriptSegment) {
    const step = this.steps.get(segment.id)
    if (!step) return
    this.queue = this.queue.then(() => this.run(step, segment)).catch(err => console.error('[scripted agent]', err))
  }

  private wait(ms: number) {
    return sleep(Math.max(60, ms / this.speed))
  }

  private async run(step: Step, segment: TranscriptSegment) {
    if (!rooms.get(this.roomId)) return // deleted
    // the highlighter: notes land a beat after the sentence ends
    if (step.notes?.length) {
      await this.wait(700)
      for (const { ref, ...note } of step.notes) {
        if (!rooms.get(this.roomId)) return
        const quote = findQuote(segment.text, note.quote)
        const saved = rooms.addNote(this.roomId, { ...note, quote, segmentId: segment.id })
        if (ref) this.refs.set(ref, saved.id)
        await this.wait(250)
      }
    }
    // the board agent: think, then a burst of tool calls
    if (step.ops?.length) {
      rooms.setStatus(this.roomId, 'thinking')
      await this.wait(1400)
      rooms.setStatus(this.roomId, 'drawing')
      for (const [name, input] of step.ops) {
        if (!rooms.get(this.roomId)) return
        await rooms.applyOp(this.roomId, name, this.resolveRefs(input))
        await this.wait(name === 'set_topic' || name === 'set_comparison' || name === 'group_notes' ? 900 : 320)
      }
      rooms.doneWorking(this.roomId)
    }
    // the teammate: think a moment, then post in the panel
    if (step.suggestions?.length) {
      rooms.setTeammate(this.roomId, 'thinking')
      await this.wait(2200)
      for (const suggestion of step.suggestions) {
        if (!rooms.get(this.roomId)) return
        rooms.addSuggestion(this.roomId, { ...suggestion, sources: [] })
        await this.wait(400)
      }
      rooms.setTeammate(this.roomId, 'idle')
    }
  }

  /** Swap "ref:<name>" strings (anywhere in the input) for the real note ids; the op's schema checks the rest. */
  private resolveRefs(input: unknown): unknown {
    if (typeof input === 'string') return input.startsWith('ref:') ? (this.refs.get(input.slice(4)) ?? input) : input
    if (Array.isArray(input)) return input.map(v => this.resolveRefs(v))
    if (input && typeof input === 'object') {
      return Object.fromEntries(Object.entries(input).map(([k, v]) => [k, this.resolveRefs(v)]))
    }
    return input
  }
}
