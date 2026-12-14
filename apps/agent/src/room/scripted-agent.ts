import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { NoteKind, TranscriptSegment } from '@openroom/shared'
import { SCRIPTS_DIR } from '../meeting/mock.ts'
import { boardOps, type BoardOpName } from './board-ops.ts'
import { rooms } from './store.ts'

/**
 * A recorded agent run for a mock meeting (scripts/<name>.agent.json). It goes
 * through the same store calls as the live loops, with the same status changes,
 * so the board builds up exactly like a live run, and identically every take.
 * Used when there's no ANTHROPIC_API_KEY, or when a room asks for agent: 'scripted'.
 */

type ScriptNote = { ref?: string; kind: NoteKind; text: string; quote: string; owner?: string; due?: string; value?: string }
type Step = { at: string; notes?: ScriptNote[]; ops?: [BoardOpName, Record<string, unknown>][] }

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

export class ScriptedAgent {
  private steps = new Map<string, Step>()
  private refs = new Map<string, string>()
  private queue: Promise<void> = Promise.resolve()

  constructor(
    private roomId: string,
    private speed = 1,
  ) {}

  async load(script = 'launch-planning') {
    const file = path.join(SCRIPTS_DIR, `${script}.agent.json`)
    const { steps } = JSON.parse(await readFile(file, 'utf8')) as { steps: Step[] }
    for (const step of steps) {
      for (const [name] of step.ops ?? []) if (!(name in boardOps)) throw new Error(`${file}: unknown op ${name}`)
      this.steps.set(step.at, step)
    }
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
    // fast loop: notes land a beat after the sentence ends
    if (step.notes?.length) {
      await this.wait(700)
      for (const { ref, ...note } of step.notes) {
        const quote = segment.text.includes(note.quote) ? note.quote : segment.text
        const saved = rooms.addNote(this.roomId, { ...note, quote, segmentId: segment.id })
        if (ref) this.refs.set(ref, saved.id)
        await this.wait(250)
      }
    }
    // slow loop: think, then a burst of tool calls
    if (step.ops?.length) {
      rooms.setStatus(this.roomId, 'thinking')
      await this.wait(1400)
      rooms.setStatus(this.roomId, 'drawing')
      for (const [name, input] of step.ops) {
        await rooms.applyOp(this.roomId, name, this.resolveRefs(input))
        await this.wait(name === 'set_topic' || name === 'set_comparison' || name === 'group_notes' ? 900 : 320)
      }
      if (rooms.require(this.roomId).status !== 'ended') rooms.setStatus(this.roomId, 'listening')
    }
  }

  /** Swap "ref:<name>" strings (anywhere in the input) for the real note ids. */
  private resolveRefs(input: unknown): any {
    if (typeof input === 'string') return input.startsWith('ref:') ? (this.refs.get(input.slice(4)) ?? input) : input
    if (Array.isArray(input)) return input.map(v => this.resolveRefs(v))
    if (input && typeof input === 'object') {
      return Object.fromEntries(Object.entries(input).map(([k, v]) => [k, this.resolveRefs(v)]))
    }
    return input
  }
}
