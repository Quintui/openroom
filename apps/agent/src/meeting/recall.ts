import { createHmac } from 'node:crypto'
import type { MeetingCallbacks, MeetingSource } from './types.ts'

/**
 * Recall.ai (recall.ai): a hosted bot that joins Google Meet, Zoom or Teams and
 * streams the audio to a real-time speech engine. We use Deepgram Nova-3 with
 * `language: "multi"`, which follows people switching between English and
 * Russian mid-sentence. Recall's own engine only does mixed languages in batches
 * every few minutes, so it's no good for a live board.
 *
 * Setup: a Recall account (RECALL_API_KEY, and RECALL_REGION if it isn't
 * us-west-2), with a Deepgram key added under Transcription in Recall's
 * dashboard for the same region.
 *
 * Flow (docs.recall.ai):
 *   POST /api/v1/bot/                         join, with a webhook for transcript events
 *   GET  /api/v1/bot/{id}/                    status_changes: joining_call → in_waiting_room → in_call_recording → done
 *   POST /api/v1/bot/{id}/send_chat_message/  the board link in the call's chat
 *   POST /api/v1/bot/{id}/leave_call/
 *
 * Transcript lines arrive at /hooks/recall/{room}?token=… on the web app (public),
 * which forwards them here: `transcript.partial_data` while someone is talking,
 * `transcript.data` once the sentence is final.
 */

type Word = { text: string; start_timestamp?: { relative: number } | null }
type Participant = { id: number; name: string | null }
type TranscriptEvent = {
  event: string
  data?: { data?: { words?: Word[]; participant?: Participant } }
}
type StatusChange = { code: string; sub_code?: string | null }

const STATUS_MS = 3000
/** Leave once everyone else has gone for this long (seconds). */
const LEFT_ALONE_S = 120

/** The secret in a room's webhook URL, so only Recall (who we gave it to) can post lines. */
export const recallToken = (roomId: string) =>
  createHmac('sha256', process.env.RECALL_API_KEY ?? '').update(`openroom:${roomId}`).digest('hex').slice(0, 32)

export const recallConfigured = () => Boolean(process.env.RECALL_API_KEY)

export class RecallMeeting implements MeetingSource {
  private base = `https://${process.env.RECALL_REGION || 'us-west-2'}.recall.ai/api/v1`
  private key = process.env.RECALL_API_KEY ?? ''
  private botId?: string
  private statusPoll?: NodeJS.Timeout
  private joined = false
  private ended = false
  private finals = 0

  constructor(
    private cb: MeetingCallbacks,
    private meetingUrl: string,
    private roomId: string,
  ) {
    if (!/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/i.test(meetingUrl)) {
      throw new Error(`Not a Google Meet link: ${meetingUrl}`)
    }
  }

  async start() {
    const board = process.env.PUBLIC_BOARD_URL ?? 'http://localhost:3000'
    const bot = await this.api('POST', '/bot/', {
      meeting_url: this.meetingUrl,
      bot_name: 'openroom',
      recording_config: {
        transcript: {
          provider: {
            deepgram_streaming: {
              model: 'nova-3',
              language: 'multi', // English and Russian, switching mid-sentence
              interim_results: true, // words while someone is still talking
              keyterm: ['Claude', 'openroom'], // so "Claude, …" isn't heard as "cloud"
            },
          },
          // one audio stream per person where Meet allows it: names come for free
          diarization: { use_separate_streams_when_available: true },
        },
        realtime_endpoints: [
          {
            type: 'webhook',
            url: `${board}/hooks/recall/${this.roomId}?token=${recallToken(this.roomId)}`,
            events: ['transcript.data', 'transcript.partial_data'],
          },
        ],
      },
      automatic_leave: { everyone_left_timeout: { timeout: LEFT_ALONE_S } },
    })
    this.botId = String(bot.id)
    this.cb.onNotice?.('Bot is on its way into the call')
    this.statusPoll = setInterval(() => void this.pollStatus(), STATUS_MS)
  }

  async postChat(text: string) {
    if (!this.botId) return
    await this.api('POST', `/bot/${this.botId}/send_chat_message/`, { to: 'everyone', message: text }).catch(err =>
      console.warn('[recall] could not post in the meeting chat:', String(err)),
    )
  }

  async stop() {
    this.ended = true
    clearInterval(this.statusPoll)
    if (this.botId) await this.api('POST', `/bot/${this.botId}/leave_call/`).catch(() => {})
  }

  /** A transcript event Recall posted to our webhook. */
  handleEvent(event: TranscriptEvent) {
    if (this.ended) return
    const words = event.data?.data?.words ?? []
    const who = event.data?.data?.participant
    const speaker = who?.name?.trim() || 'Someone'
    const live = `live:${who?.id ?? speaker}`
    const text = words
      .map(w => w.text)
      .join(' ')
      .replace(/\s+([,.!?;:…])/g, '$1')
      .trim()
    const startMs = Math.round((words[0]?.start_timestamp?.relative ?? 0) * 1000)
    this.markJoined()

    if (event.event === 'transcript.partial_data') {
      // one grey line per speaker, rewritten as they talk
      this.cb.onSegment({ id: live, speaker, text, startMs, final: false })
    } else if (event.event === 'transcript.data' && text) {
      this.cb.onSegment({ id: live, speaker, text: '', startMs, final: false })
      this.cb.onSegment({ id: `r${++this.finals}`, speaker, text, startMs, final: true })
    }
  }

  private async pollStatus() {
    if (this.ended || !this.botId) return
    let bot: { status_changes?: StatusChange[] }
    try {
      bot = await this.api('GET', `/bot/${this.botId}/`)
    } catch {
      return // a blip: try again
    }
    const last = bot.status_changes?.at(-1)
    switch (last?.code) {
      case 'joining_call':
        this.cb.onNotice?.('Bot is joining the call')
        break
      case 'in_waiting_room':
        this.cb.onNotice?.('Waiting in the lobby · admit “openroom” in Meet')
        break
      case 'in_call_not_recording':
      case 'in_call_recording':
        this.markJoined()
        break
      case 'fatal':
        this.cb.onNotice?.(`The bot couldn’t stay in the call${last.sub_code ? ` (${last.sub_code.replaceAll('_', ' ')})` : ''}`)
        this.finish()
        break
      case 'call_ended':
      case 'done':
        this.finish()
        break
    }
  }

  private markJoined() {
    if (this.joined) return
    this.joined = true
    this.cb.onJoined()
  }

  private finish() {
    if (this.ended) return
    this.ended = true
    clearInterval(this.statusPoll)
    this.cb.onEnded()
  }

  private async api(method: string, path: string, body?: unknown) {
    const res = await fetch(`${this.base}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Token ${this.key}` },
      body: body ? JSON.stringify(body) : undefined,
    })
    if (!res.ok) throw new Error(`Recall ${method} ${path}: ${res.status} ${await res.text()}`)
    const text = await res.text()
    return text ? JSON.parse(text) : {}
  }
}
