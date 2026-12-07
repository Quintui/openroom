import type { Mastra } from '@mastra/core'
import { RequestContext } from '@mastra/core/request-context'
import type { CreateRoomBody, Room, TranscriptSegment } from '@openroom/shared'
import { HighlighterOutput } from '../mastra/agents/highlighter.ts'
import type { BoardRequestContext } from '../mastra/tools/board-tools.ts'
import { MockMeeting } from '../meeting/mock.ts'
import { VexaMeeting } from '../meeting/vexa.ts'
import type { MeetingCallbacks, MeetingSource } from '../meeting/types.ts'
import { rooms } from './store.ts'

const SLOW_LOOP_MS = Number(process.env.OPENROOM_SLOW_LOOP_MS ?? 25_000)
const FAST_WINDOW = 12 // segments of context for the highlighter
const BOARD_WINDOW = 80 // segments of context for the board agent
const ADDRESSED = /\b(claude|openroom)\b[,:]?\s*/i

/**
 * Runs one meeting: the meeting source feeds transcript segments in, and two
 * loops turn them into the board.
 *
 *   fast loop  every finished sentence → Haiku → highlights / decisions / actions
 *   slow loop  every ~25 s or on "Claude, …" → Opus with board tools → diagram
 */
export class RoomController {
  private source: MeetingSource
  private fastQueue: Promise<void> = Promise.resolve()
  private slowTimer?: NodeJS.Timeout
  private slowRunning = false
  private lastBoardSegment = -1
  private pendingAsk?: string

  constructor(
    private mastra: Mastra,
    private room: Room,
    opts: CreateRoomBody,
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
        // TODO: Recall adapter (hosted plan B) — see README "Meeting connection"
        throw new Error(`Meeting source "${opts.source}" is not implemented yet`)
    }
  }

  async start() {
    await this.source.start()
    this.slowTimer = setInterval(() => void this.runSlowLoop(), SLOW_LOOP_MS)
  }

  async end() {
    clearInterval(this.slowTimer)
    await this.runSlowLoop() // one last pass so the board is complete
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
      `Hi, I'm openroom. I'm listening and drawing along. Live board: ${base}/r/${this.room.id}`,
    )
  }

  private onSegment(segment: TranscriptSegment) {
    rooms.upsertSegment(this.room.id, segment)
    if (!segment.final) return

    const ask = segment.text.match(ADDRESSED)
    if (ask) {
      this.pendingAsk = `${segment.speaker}: ${segment.text}`
      void this.runSlowLoop()
    }
    // Serialize fast-loop calls so rail items arrive in transcript order.
    this.fastQueue = this.fastQueue.then(() => this.runFastLoop(segment)).catch(err =>
      this.mastra.getLogger()?.error('fast loop failed', { err }),
    )
  }

  // ── fast loop ─────────────────────────────────────────────────────────────

  private async runFastLoop(segment: TranscriptSegment) {
    const room = rooms.require(this.room.id)
    const finals = room.segments.filter(s => s.final)
    const window = finals.slice(-FAST_WINDOW)

    const agent = this.mastra.getAgentById('highlighter')
    const res = await agent.generate(
      [
        'Recent transcript:',
        ...window.map(s => `[${s.id}] ${s.speaker}: ${s.text}`),
        '',
        `Newest segment to judge: [${segment.id}] ${segment.speaker}: ${segment.text}`,
        '',
        'Already on the rail:',
        ...(room.rail.length ? room.rail.map(r => `- ${r.kind}: ${r.text}`) : ['(nothing yet)']),
      ].join('\n'),
      {
        structuredOutput: { schema: HighlighterOutput },
        modelSettings: { reasoning: 'low' },
      },
    )

    for (const item of res.object?.items ?? []) {
      // Keep the underline honest: the quote must really be in the segment.
      const quote = segment.text.includes(item.quote) ? item.quote : segment.text
      rooms.addRail(this.room.id, { ...item, quote, segmentId: segment.id })
    }
  }

  // ── slow loop ─────────────────────────────────────────────────────────────

  private async runSlowLoop() {
    if (this.slowRunning) return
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

      const { title, nodes, edges } = room.board
      const agent = this.mastra.getAgentById('board-agent')
      const stream = await agent.stream(
        [
          `Board now: ${JSON.stringify({ title, nodes: nodes.map(({ x, y, ...n }) => n), edges })}`,
          '',
          'Transcript (oldest first):',
          ...finals.slice(-BOARD_WINDOW).map(s => `[${s.id}] ${s.speaker}: ${s.text}`),
          '',
          ask ? `Someone asked you directly: "${ask}"` : 'Update the board if something new and drawable was said.',
        ].join('\n'),
        { requestContext, maxSteps: 16, modelSettings: { reasoning: 'low' } },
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
  const room = rooms.create({ title: body.title, meetingUrl: body.meetingUrl, source: body.source })
  const controller = new RoomController(mastra, room, body)
  controllers.set(room.id, controller)
  await controller.start()
  return room
}

export const getController = (roomId: string) => controllers.get(roomId)
