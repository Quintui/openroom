import type { Mastra } from '@mastra/core'
import { RequestContext } from '@mastra/core/request-context'
import type { CreateRoomBody, Room, TranscriptSegment } from '@openroom/shared'
import { HighlighterOutput } from '../mastra/agents/highlighter.ts'
import type { BoardRequestContext } from '../mastra/tools/board-tools.ts'
import { MockMeeting } from '../meeting/mock.ts'
import { VexaMeeting } from '../meeting/vexa.ts'
import type { MeetingCallbacks, MeetingSource } from '../meeting/types.ts'
import { ScriptedAgent } from './scripted-agent.ts'
import { rooms } from './store.ts'

const SLOW_LOOP_MS = Number(process.env.OPENROOM_SLOW_LOOP_MS ?? 25_000)
const FAST_WINDOW = 12 // segments of context for the highlighter
const BOARD_WINDOW = 80 // segments of context for the board agent
const ADDRESSED = /\b(claude|openroom)\b[,:]?\s*/i

/**
 * Runs one meeting: the meeting source feeds transcript segments in, and two
 * loops turn them into the board.
 *
 *   fast loop  every finished sentence → Haiku → decisions, actions, questions, numbers
 *   slow loop  every ~25 s or on "Claude, …" → Opus with board tools → topic,
 *              diagram, comparisons, timeline
 *
 * Mock meetings without an API key replay a recorded agent run instead
 * (room/scripted-agent.ts), through the same store calls.
 */
export class RoomController {
  private source: MeetingSource
  private scripted?: ScriptedAgent
  private fastQueue: Promise<void> = Promise.resolve()
  private slowTimer?: NodeJS.Timeout
  private slowRunning = false
  private lastBoardSegment = -1
  private pendingAsk?: string
  private ended = false

  constructor(
    private mastra: Mastra,
    private room: Room,
    private opts: CreateRoomBody,
  ) {
    const cb: MeetingCallbacks = {
      onJoined: () => void this.onJoined(),
      onSegment: s => this.onSegment(s),
      onEnded: () => void this.end(),
    }
    switch (opts.source) {
      case 'mock':
        this.source = new MockMeeting(cb, { script: opts.script, speed: opts.speed })
        break
      case 'vexa':
        if (!opts.meetingUrl) throw new Error('A Google Meet link is required')
        this.source = new VexaMeeting(cb, opts.meetingUrl)
        break
      default:
        // TODO: Recall adapter (hosted plan B) — see README "Joining a real meeting"
        throw new Error(`Meeting source "${opts.source}" is not implemented yet`)
    }
    if (room.agent === 'scripted') this.scripted = new ScriptedAgent(room.id, opts.speed)
  }

  async start() {
    await this.scripted?.load(this.opts.script)
    await this.source.start()
    if (!this.scripted) this.slowTimer = setInterval(() => void this.runSlowLoop(), SLOW_LOOP_MS)
  }

  async end() {
    if (this.ended) return
    this.ended = true
    clearInterval(this.slowTimer)
    if (this.scripted) await this.scripted.drain()
    else await this.runSlowLoop() // one last pass so the board is complete
    await this.source.stop()
    rooms.setStatus(this.room.id, 'ended')
  }

  /** Someone typed in the board's "Ask Claude" box. */
  ask(text: string, from: string) {
    this.pendingAsk = `${from}: ${text}`
    void this.runSlowLoop()
  }

  private async onJoined() {
    rooms.setStatus(this.room.id, 'listening')
    const base = process.env.PUBLIC_BOARD_URL ?? 'http://localhost:3000'
    await this.source.postChat(
      `Hi, I'm openroom. I'm listening and keeping a live board of this call: ${base}/r/${this.room.id}`,
    )
  }

  private onSegment(segment: TranscriptSegment) {
    rooms.upsertSegment(this.room.id, segment)
    if (!segment.final) return

    if (this.scripted) return this.scripted.onFinal(segment)

    if (ADDRESSED.test(segment.text)) {
      this.pendingAsk = `${segment.speaker}: ${segment.text}`
      void this.runSlowLoop()
    }
    // Serialize fast-loop calls so notes arrive in transcript order.
    this.fastQueue = this.fastQueue.then(() => this.runFastLoop(segment)).catch(err =>
      this.mastra.getLogger()?.error('fast loop failed', { err }),
    )
  }

  // ── fast loop ─────────────────────────────────────────────────────────────

  private async runFastLoop(segment: TranscriptSegment) {
    const room = rooms.require(this.room.id)
    const window = room.segments.filter(s => s.final).slice(-FAST_WINDOW)

    const agent = this.mastra.getAgentById('highlighter')
    const res = await agent.generate(
      [
        'Recent transcript:',
        ...window.map(s => `[${s.id}] ${s.speaker}: ${s.text}`),
        '',
        `Newest segment to judge: [${segment.id}] ${segment.speaker}: ${segment.text}`,
        '',
        'Notes so far:',
        ...(room.notes.length ? room.notes.map(n => `- ${n.kind}: ${n.value ?? ''} ${n.text}`) : ['(none yet)']),
      ].join('\n'),
      {
        structuredOutput: { schema: HighlighterOutput },
        modelSettings: { reasoning: 'low' },
      },
    )

    for (const item of res.object?.items ?? []) {
      // Keep the underline honest: the quote must really be in the segment.
      const quote = segment.text.includes(item.quote) ? item.quote : segment.text
      rooms.addNote(this.room.id, { ...item, quote, segmentId: segment.id })
    }
  }

  // ── slow loop ─────────────────────────────────────────────────────────────

  private async runSlowLoop() {
    if (this.slowRunning || this.scripted) return
    const room = rooms.require(this.room.id)
    const finals = room.segments.filter(s => s.final)
    const newest = finals.length - 1
    if (newest <= this.lastBoardSegment && !this.pendingAsk) return

    this.slowRunning = true
    const ask = this.pendingAsk
    this.pendingAsk = undefined
    this.lastBoardSegment = newest
    rooms.setStatus(this.room.id, 'thinking')

    try {
      const requestContext = new RequestContext<BoardRequestContext>()
      requestContext.set('roomId', this.room.id)

      const { diagram, ...rest } = room.board
      const board = {
        ...rest,
        diagram: {
          title: diagram.title,
          nodes: diagram.nodes.map(({ x, y, ...n }) => n),
          edges: diagram.edges.map(({ points, labelAt, ...e }) => e),
        },
      }
      const openQuestions = room.notes.filter(n => n.kind === 'question' && !n.answer)

      const agent = this.mastra.getAgentById('board-agent')
      const stream = await agent.stream(
        [
          `Board now: ${JSON.stringify(board)}`,
          '',
          'Open questions:',
          ...(openQuestions.length ? openQuestions.map(q => `- [${q.id}] ${q.text}`) : ['(none)']),
          '',
          'Transcript (oldest first):',
          ...finals.slice(-BOARD_WINDOW).map(s => `[${s.id}] ${s.speaker}: ${s.text}`),
          '',
          ask ? `Someone asked you directly: "${ask}"` : 'Update the board if something new happened.',
        ].join('\n'),
        { requestContext, maxSteps: 24, modelSettings: { reasoning: 'low' } },
      )
      for await (const chunk of stream.fullStream) {
        if (chunk.type === 'tool-call') rooms.setStatus(this.room.id, 'drawing')
      }
    } catch (err) {
      this.mastra.getLogger()?.error('slow loop failed', { err })
    } finally {
      this.slowRunning = false
      if (rooms.require(this.room.id).status !== 'ended') rooms.setStatus(this.room.id, 'listening')
    }
  }
}

const controllers = new Map<string, RoomController>()

export async function openRoom(mastra: Mastra, body: CreateRoomBody) {
  const scripted = body.source === 'mock' && (body.agent === 'scripted' || !process.env.ANTHROPIC_API_KEY)
  if (scripted && body.agent !== 'scripted') {
    console.warn('[openroom] No ANTHROPIC_API_KEY: replaying the scripted agent run for this mock meeting.')
  }
  const room = rooms.create({
    title: body.title,
    meetingUrl: body.meetingUrl,
    source: body.source,
    agent: scripted ? 'scripted' : 'live',
  })
  const controller = new RoomController(mastra, room, body)
  controllers.set(room.id, controller)
  await controller.start()
  return room
}

export const getController = (roomId: string) => controllers.get(roomId)
