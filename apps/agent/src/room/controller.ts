import { openCanvas } from '../canvas/server.ts'
import type { Mastra } from '@mastra/core'
import { RequestContext } from '@mastra/core/request-context'
import type { CreateRoomBody, Room, TranscriptSegment } from '@openroom/shared'
import { HighlighterOutput } from '../mastra/agents/highlighter.ts'
import type { BoardRequestContext } from '../mastra/tools/board-tools.ts'
import type { TeammateRequestContext } from '../mastra/agents/teammate.ts'
import { MockMeeting } from '../meeting/mock.ts'
import { RecallMeeting, recallConfigured } from '../meeting/recall.ts'
import { VexaMeeting } from '../meeting/vexa.ts'
import type { MeetingCallbacks, MeetingSource } from '../meeting/types.ts'
import { ScriptedAgent } from './scripted-agent.ts'
import { rooms } from './store.ts'

const SLOW_LOOP_MS = Number(process.env.OPENROOM_SLOW_LOOP_MS ?? 25_000)
const FAST_WINDOW = 12 // segments of context for the highlighter
const BOARD_WINDOW = 80 // segments of context for the board agent (at least)
/**
 * The board agent's transcript starts on a multiple of this, and is sent in
 * blocks of this many segments, so earlier blocks are byte-identical from one
 * run to the next and come back from the prompt cache.
 */
const CHUNK = 20
const CACHE = { anthropic: { cacheControl: { type: 'ephemeral' as const } } }

/** Effort per loop; the models are set in the agents (OPENROOM_*_MODEL). */
const BOARD_EFFORT = (process.env.OPENROOM_BOARD_EFFORT ?? 'low') as Effort
const NOTES_EFFORT = (process.env.OPENROOM_NOTES_EFFORT ?? 'low') as Effort
const TEAMMATE_EFFORT = (process.env.OPENROOM_TEAMMATE_EFFORT ?? 'low') as Effort
type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

/** The teammate: on unless OPENROOM_TEAMMATE=off. */
const TEAMMATE = process.env.OPENROOM_TEAMMATE !== 'off'
const TEAMMATE_LOOP_MS = Number(process.env.OPENROOM_TEAMMATE_MS ?? 40_000)
/** at least this long between two messages nobody asked for, so it doesn't chatter */
const TEAMMATE_QUIET_MS = 60_000
const TEAMMATE_WINDOW = 60 // segments of context (at least)

/**
 * Anthropic options for a call. Opus and Sonnet get the server-side fallback:
 * if a safety classifier declines a request, it's retried on another model
 * instead of the board silently not updating. Haiku has no server-side fallback.
 */
const anthropicOptions = (model: string, effort: Effort) => ({
  anthropic: {
    effort,
    ...(/haiku/.test(model) ? {} : { fallbacks: 'default' as const, anthropicBeta: ['server-side-fallback-2026-07-01'] }),
  },
})

/** One line per model call: what it cost and whether the cache worked. */
function logUsage(loop: string, model: string, ms: number, u: Record<string, unknown> | undefined, tools: string[] = []) {
  const n = (k: string) => Number(u?.[k] ?? 0)
  console.log(
    `[usage] ${loop} ${model} ${ms}ms in=${n('inputTokens')} cached=${n('cachedInputTokens')} out=${n('outputTokens')} reasoning=${n('reasoningTokens')}${tools.length ? ` tools=${tools.join(',')}` : ''}`,
  )
}
// "Claude, …": speech-to-text often hears clot / clod / clode / claud, and Клод / Клауд in Russian
const ADDRESSED = /(^|[^\p{L}])(claude?|clode|clod|clot|openroom|клод|клауд)(?=[^\p{L}]|$)/iu

/**
 * Runs one meeting: the meeting source feeds transcript segments in, and two
 * loops turn them into the board.
 *
 *   fast loop  every finished sentence → Haiku → sticky notes: ideas, decisions,
 *              actions, questions, numbers
 *   slow loop  every ~25 s or on "Claude, …" → Opus with board tools → topic,
 *              sticky clusters, diagram, comparisons, timeline
 *   teammate   every ~40 s, after an open question, or on "Claude, …" → Opus
 *              with web search → a suggestion, risk, looked-up fact or answer
 *              in the panel (answers to spoken questions also go in the call chat)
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
  /** the meeting was deleted: drop any late work instead of touching a room that's gone */
  private gone = false
  private teammateTimer?: NodeJS.Timeout
  private teammateRunning = false
  private lastTeammateSegment = -1
  private lastUnprompted = 0
  private teammateAsk?: { from: string; text: string; spoken: boolean }

  constructor(
    private mastra: Mastra,
    private room: Room,
    private opts: CreateRoomBody,
  ) {
    const cb: MeetingCallbacks = {
      onJoined: () => void this.onJoined(),
      onSegment: s => this.onSegment(s),
      onEnded: () => void this.end(),
      onNotice: notice => rooms.setNotice(this.room.id, notice),
    }
    switch (opts.source) {
      case 'mock':
        this.source = new MockMeeting(cb, { script: opts.script, speed: opts.speed })
        break
      case 'vexa':
        if (!opts.meetingUrl) throw new Error('A Google Meet link is required')
        this.source = new VexaMeeting(cb, opts.meetingUrl)
        break
      case 'recall':
        if (!opts.meetingUrl) throw new Error('A Google Meet link is required')
        this.source = new RecallMeeting(cb, opts.meetingUrl, room.id)
        break
      default:
        throw new Error(`Meeting source "${opts.source}" is not implemented yet`)
    }
    if (room.agent === 'scripted') this.scripted = new ScriptedAgent(room.id, opts.speed)
  }

  async start() {
    await this.scripted?.load(this.opts.script)
    await this.source.start()
    if (!this.scripted) this.slowTimer = setInterval(() => void this.runSlowLoop(), SLOW_LOOP_MS)
    if (!this.scripted && TEAMMATE) this.teammateTimer = setInterval(() => void this.runTeammate(), TEAMMATE_LOOP_MS)
  }

  async end() {
    if (this.ended) return
    this.ended = true
    clearInterval(this.slowTimer)
    clearInterval(this.teammateTimer)
    if (this.scripted) await this.scripted.drain()
    else await this.runSlowLoop() // one last pass so the board is complete
    await this.source.stop()
    if (!this.gone) rooms.setStatus(this.room.id, 'ended')
  }

  /** The meeting was deleted. Stop the timers; runs already in flight finish quietly. */
  dispose() {
    this.gone = true
    this.ended = true
    clearInterval(this.slowTimer)
    clearInterval(this.teammateTimer)
  }

  /** Someone typed in the board's "Ask Claude" box. */
  /** the meeting bot behind this room (the Recall webhook hands it transcript lines) */
  get meeting() {
    return this.source
  }

  ask(text: string, from: string, selection?: string[]) {
    this.pendingAsk = selection?.length
      ? `${from}: ${text}\n(They selected this on the whiteboard and are asking about it:\n${selection.map(s => `  - ${s}`).join('\n')})`
      : `${from}: ${text}`
    void this.runSlowLoop()
    this.teammateAsk = { from, text, spoken: false }
    void this.runTeammate()
  }

  private async onJoined() {
    rooms.setNotice(this.room.id, undefined)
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
      this.teammateAsk = { from: segment.speaker, text: segment.text, spoken: true }
      void this.runTeammate()
    }
    // Serialize fast-loop calls so notes arrive in transcript order.
    this.fastQueue = this.fastQueue.then(() => this.runFastLoop(segment)).catch(err =>
      this.mastra.getLogger()?.error('fast loop failed', { err }),
    )
  }

  // ── fast loop ─────────────────────────────────────────────────────────────

  private async runFastLoop(segment: TranscriptSegment) {
    if (this.gone) return
    const room = rooms.require(this.room.id)
    const window = room.segments.filter(s => s.final).slice(-FAST_WINDOW)

    const agent = this.mastra.getAgentById('highlighter')
    const t0 = Date.now()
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
        providerOptions: anthropicOptions(String((await agent.getModel()).modelId), NOTES_EFFORT),
      },
    )
    logUsage('notes', String((await agent.getModel()).modelId), Date.now() - t0, res.usage as Record<string, unknown>)

    for (const item of res.object?.items ?? []) {
      // Keep the underline honest: the quote must really be in the segment.
      const quote = segment.text.includes(item.quote) ? item.quote : segment.text
      rooms.addNote(this.room.id, { ...item, quote, segmentId: segment.id })
    }
    // an open question: the teammate may know (or can look up) the answer
    if (res.object?.items.some(i => i.kind === 'question')) void this.runTeammate()
  }

  // ── teammate ──────────────────────────────────────────────────────────────

  private async runTeammate() {
    if (!TEAMMATE || this.scripted || this.teammateRunning || this.gone) return
    const room = rooms.require(this.room.id)
    const finals = room.segments.filter(s => s.final)
    const newest = finals.length - 1
    const ask = this.teammateAsk
    if (!ask) {
      if (this.ended || finals.length < 4 || newest <= this.lastTeammateSegment) return
      if (Date.now() - this.lastUnprompted < TEAMMATE_QUIET_MS) return
    }
    this.teammateAsk = undefined
    this.teammateRunning = true
    this.lastTeammateSegment = newest
    if (ask) rooms.setHelper(this.room.id, 'thinking')

    try {
      const requestContext = new RequestContext<TeammateRequestContext>()
      requestContext.set('roomId', this.room.id)
      requestContext.set('found', new Map())
      requestContext.set('posted', [])
      if (ask) {
        requestContext.set('askedBy', ask.from)
        requestContext.set('asked', ask.text)
      }

      // same caching scheme as the board: whole blocks first, changing parts last
      const from = Math.max(0, Math.floor((finals.length - TEAMMATE_WINDOW) / CHUNK) * CHUNK)
      const lines = finals.slice(from).map(s => `[${s.id}] ${s.speaker}: ${s.text}`)
      const blocks: string[] = []
      for (let i = 0; i < lines.length; i += CHUNK) blocks.push(lines.slice(i, i + CHUNK).join('\n'))
      const whole = lines.length % CHUNK === 0 ? blocks.length : blocks.length - 1

      const open = room.notes.filter(n => n.kind === 'question' && !n.answer).map(n => `- ${n.text}`)
      const decided = room.notes.filter(n => n.kind === 'decision').map(n => `- ${n.text}`)
      const said = room.suggestions.map(
        s => `- (${s.kind}${s.askedBy ? `, to ${s.askedBy}` : ''}) ${s.title}: ${s.text}`,
      )
      const content = [
        { type: 'text' as const, text: 'Transcript (oldest first):' },
        ...blocks.map((text, i) => ({ type: 'text' as const, text, ...(i === whole - 1 ? { providerOptions: CACHE } : {}) })),
        {
          type: 'text' as const,
          text: [
            `Open questions on the board:\n${open.join('\n') || '(none)'}`,
            `Decisions so far:\n${decided.join('\n') || '(none)'}`,
            `What you already said in this call:\n${said.join('\n') || '(nothing yet)'}`,
            `Today: ${new Date().toISOString().slice(0, 10)}`,
            ask
              ? `${ask.from} asked you directly${ask.spoken ? ' (out loud, in the call)' : ' (typed on the board)'}: "${ask.text}"`
              : 'Is there something worth saying right now?',
          ].join('\n\n'),
        },
      ]

      const agent = this.mastra.getAgentById('teammate')
      const model = String((await agent.getModel()).modelId)
      const found = requestContext.get('found')
      const t0 = Date.now()
      const stream = await agent.stream([{ role: 'user', content }], {
        requestContext,
        maxSteps: 6,
        providerOptions: anthropicOptions(model, TEAMMATE_EFFORT),
      })
      const calls: string[] = []
      for await (const chunk of stream.fullStream) {
        if (chunk.type === 'tool-call') calls.push(chunk.payload.toolName)
        if (chunk.type === 'source' && chunk.payload.url) found.set(chunk.payload.url, chunk.payload.title ?? '')
        if (chunk.type === 'tool-call' && /search/.test(chunk.payload.toolName)) rooms.setHelper(this.room.id, 'searching')
        if (chunk.type === 'tool-call' && chunk.payload.toolName === 'suggest') rooms.setHelper(this.room.id, 'idle')
      }
      logUsage('teammate', model, Date.now() - t0, (await stream.totalUsage) as Record<string, unknown>, calls)

      const posted = requestContext.get('posted')
      if (posted.length && !ask) this.lastUnprompted = Date.now()
      // someone asked out loud: they may not be looking at the board, so answer in the call too
      if (ask?.spoken) {
        for (const s of posted) {
          const link = s.sources[0] ? ` (${s.sources[0].url})` : ''
          await this.source.postChat(`Claude: ${s.title}. ${s.text}${link}`.slice(0, 500))
        }
      }
    } catch (err) {
      this.mastra.getLogger()?.error('teammate failed', { err })
    } finally {
      this.teammateRunning = false
      if (this.gone || !rooms.get(this.room.id)) return
      rooms.setHelper(this.room.id, 'idle')
      // someone asked while it was busy: answer them now
      if (this.teammateAsk) void this.runTeammate()
    }
  }

  // ── slow loop ─────────────────────────────────────────────────────────────

  private async runSlowLoop() {
    if (this.slowRunning || this.scripted || this.gone) return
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
      const label = (n: (typeof room.notes)[number]) =>
        [n.kind, n.value, n.text, n.owner && `owner ${n.owner}`, n.answer && `answered: ${n.answer.text}`]
          .filter(Boolean)
          .join(' · ')

      const agent = this.mastra.getAgentById('board-agent')
      // Stable first, changing last, so the prompt cache can reuse the front:
      // whole transcript blocks (never change), then the newest block and the
      // notes, then the board state, today's date and the request.
      const from = Math.max(0, Math.floor((finals.length - BOARD_WINDOW) / CHUNK) * CHUNK)
      const lines = finals.slice(from).map(s => `[${s.id}] ${s.speaker}: ${s.text}`)
      const blocks: string[] = []
      for (let i = 0; i < lines.length; i += CHUNK) blocks.push(lines.slice(i, i + CHUNK).join('\n'))
      const whole = lines.length % CHUNK === 0 ? blocks.length : blocks.length - 1
      const notes = [
        'Sticky notes on the board (id, kind, text):',
        ...(room.notes.length ? room.notes.map(n => `- [${n.id}] ${label(n)}`) : ['(none)']),
      ].join('\n')
      const content = [
        { type: 'text' as const, text: 'Transcript (oldest first):' },
        ...blocks.map((text, i) => ({
          type: 'text' as const,
          text,
          // the last whole block: the part that repeats on the next run
          ...(i === whole - 1 ? { providerOptions: CACHE } : {}),
        })),
        { type: 'text' as const, text: notes, providerOptions: CACHE },
        {
          type: 'text' as const,
          text: [
            `Board now: ${JSON.stringify(board)}`,
            `Today: ${new Date().toISOString().slice(0, 10)}`,
            ask ? `Someone asked you directly: "${ask}"` : 'Update the board if something new happened.',
          ].join('\n\n'),
        },
      ]

      const t0 = Date.now()
      const stream = await agent.stream([{ role: 'user', content }], {
        requestContext,
        maxSteps: 24,
        providerOptions: anthropicOptions(String((await agent.getModel()).modelId), BOARD_EFFORT),
      })
      for await (const chunk of stream.fullStream) {
        if (chunk.type === 'tool-call') rooms.setStatus(this.room.id, 'drawing')
      }
      logUsage('board', String((await agent.getModel()).modelId), Date.now() - t0, (await stream.totalUsage) as Record<string, unknown>)
    } catch (err) {
      this.mastra.getLogger()?.error('slow loop failed', { err })
    } finally {
      this.slowRunning = false
      const now = rooms.get(this.room.id)
      if (now && now.status !== 'ended') rooms.setStatus(this.room.id, 'listening')
    }
  }
}

const controllers = new Map<string, RoomController>()

export async function openRoom(mastra: Mastra, body: CreateRoomBody) {
  // a real call: Recall when it's set up (fast, accurate), else Vexa
  if (body.source !== 'mock') body = { ...body, source: recallConfigured() ? 'recall' : 'vexa' }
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
  // the shared whiteboard, with Claude on it
  openCanvas(room.id)
  const controller = new RoomController(mastra, room, body)
  controllers.set(room.id, controller)
  await controller.start()
  return room
}

export const getController = (roomId: string) => controllers.get(roomId)

/** Forget a deleted meeting's controller so nothing runs against it again. */
export function closeRoom(roomId: string) {
  controllers.get(roomId)?.dispose()
  controllers.delete(roomId)
}
