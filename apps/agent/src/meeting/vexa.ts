import { z } from 'zod'
import { meetCode } from '@openroom/shared'
import { env } from '../env.ts'
import { errorText, log } from '../log.ts'
import { every, FETCH_TIMEOUT_MS, StartError, type MeetingCallbacks, type MeetingSource } from './types.ts'

/**
 * Vexa (github.com/Vexa-ai/vexa, Apache-2.0): a bot that joins Google Meet with
 * headless Chrome and transcribes each speaker. Hosted at api.cloud.vexa.ai
 * (use a "Bot Key", vxa_bot_…), or self-hosted.
 *
 * Flow (docs.vexa.ai, checked against v0.12):
 *   POST   /bots                              start a bot for a meeting
 *   GET    /bots/status                       running bots: joining → awaiting_admission → active
 *   GET    /transcripts/google_meet/{id}      segments; drafts have completed=false
 *   DELETE /bots/google_meet/{id}             leave
 *
 * The meeting is over when our bot drops out of /bots/status (everyone left,
 * the host removed it, or it was never admitted).
 *
 * Vexa 0.12 has no way to post in the meeting chat, so postChat fails quietly:
 * share the board link from the board's Share button.
 */

// What we read from Vexa. Each segment is checked on its own, so one odd one is skipped, not the poll.
const VexaSegment = z.object({
  segment_id: z.string().nullish(),
  speaker: z.string().nullish(),
  text: z.string(),
  start: z.number(),
  completed: z.boolean().nullish(),
})
type VexaSegment = z.infer<typeof VexaSegment>
const Transcript = z.object({ segments: z.array(z.unknown()).default([]), start_time: z.string().nullish() })
const RunningBot = z.looseObject({
  platform: z.string().nullish(),
  native_meeting_id: z.string().nullish(),
  status: z.string().nullish(),
  meeting_status: z.string().nullish(),
  // optional: zod 4 makes a bare z.unknown() key required, and an entry without `data` would be dropped
  data: z.unknown().optional(),
})
const Status = z.looseObject({ running_bots: z.array(z.unknown()).nullish(), running: z.array(z.unknown()).nullish() })
const Respawn = z.object({
  meet_respawn: z.object({ attempts: z.array(z.object({ detail: z.string().nullish(), refused: z.boolean().nullish() })) }),
})

const POLL_MS = 1000
const STATUS_MS = 5000
/** A bot that never shows up as running within this window failed to start. */
const START_GRACE_MS = 60_000
/** Leave once everyone else has gone for this long. */
const LEFT_ALONE_MS = 2 * 60_000
/** Polls that may fail in a row before the room is told. */
const FAILURES_BEFORE_NOTICE = 10

/** One line for the room header while the bot is outside the call. */
function noticeFor(status: string, data: unknown): string | undefined {
  const parsed = Respawn.safeParse(data)
  const attempts = parsed.success ? parsed.data.meet_respawn.attempts : []
  const refused = attempts.filter(a => a.refused || /refused/i.test(a.detail ?? '')).length
  if (status === 'awaiting_admission') {
    return refused
      ? `Meet turned the bot away ${refused}× · now knocking again, admit “openroom” in Meet`
      : 'Waiting in the lobby · admit “openroom” in Meet'
  }
  if (refused) return `Meet turned the bot away ${refused}× · Vexa is retrying`
  return undefined
}

export class VexaMeeting implements MeetingSource {
  private base: string
  private id: string
  private stopPolls: (() => void)[] = []
  private startedAt = 0
  private seenRunning = false
  private missing = 0
  private failures = 0
  private joined = false
  private ended = false
  /** we started this bot (or picked it up after a restart): only then may stop() remove it */
  private owned = false
  private seen = new Map<string, string>() // segment id → last text sent
  private liveSpeakers = new Set<string>() // speakers with a live draft line showing
  /** when the call started (ms since epoch): Vexa's segment times are wall-clock */
  private t0?: number

  constructor(
    private cb: MeetingCallbacks,
    meetingUrl: string,
    private roomId: string,
  ) {
    if (!env.VEXA_API_URL) throw new StartError('Vexa isn’t set up on the server (VEXA_API_URL)', 503)
    const code = meetCode(meetingUrl)
    if (!code) throw new StartError('Not a Google Meet link')
    this.base = env.VEXA_API_URL.replace(/\/+$/, '')
    this.id = code
  }

  /** Vexa's bot is named after the meeting code. */
  get botId() {
    return this.id
  }

  async start() {
    try {
      await this.api('POST', '/bots', {
        platform: 'google_meet',
        native_meeting_id: this.id,
        bot_name: 'openroom',
        ...(env.VEXA_LANGUAGE && { language: env.VEXA_LANGUAGE }),
        automatic_leave: { max_time_left_alone: LEFT_ALONE_MS },
      })
      this.owned = true
    } catch (err) {
      // a bot is already on this call: follow it, but it isn't ours to remove
      if (!/: 409$/.test(String(err))) {
        log(this.roomId, 'vexa', { event: 'start failed', error: errorText(err) })
        throw new StartError('Vexa refused the bot. Check the link and that the call has started.', 502)
      }
      log(this.roomId, 'vexa', { event: 'following an existing bot' })
    }
    this.follow()
  }

  /** After a restart: the bot we started is still polling-ready; follow it again (status polling ends the room if it's gone). */
  async resume() {
    this.owned = true
    this.follow()
    log(this.roomId, 'vexa', { event: 'resumed' })
  }

  async postChat(text: string) {
    try {
      await this.api('POST', `/bots/google_meet/${this.id}/chat`, { text })
    } catch {
      log(this.roomId, 'vexa', { event: 'chat unavailable' })
    }
  }

  async stop() {
    this.ended = true
    for (const stop of this.stopPolls) stop()
    if (this.owned) await this.api('DELETE', `/bots/google_meet/${this.id}`).catch(() => {})
  }

  private follow() {
    this.startedAt = Date.now()
    this.stopPolls = [every(POLL_MS, () => this.pollTranscript()), every(STATUS_MS, () => this.pollStatus())]
  }

  /** Our bot's entry in /bots/status: the one whose meeting id is exactly ours. */
  private async pollStatus() {
    if (this.ended) return
    let status: z.infer<typeof Status>
    try {
      status = Status.parse(await this.api('GET', '/bots/status'))
    } catch (err) {
      this.failed(err)
      return // a blip: try again
    }
    if (this.ended) return // stopped while we waited
    this.recovered()
    const bots = (status.running_bots ?? status.running ?? []).flatMap(b => {
      const parsed = RunningBot.safeParse(b)
      return parsed.success ? [parsed.data] : []
    })
    const ours = bots.find(b => b.native_meeting_id === this.id && (!b.platform || b.platform === 'google_meet'))
    if (ours) {
      this.seenRunning = true
      this.missing = 0
      const state = ours.status ?? ours.meeting_status ?? ''
      if (state === 'active') this.markJoined()
      else if (!this.joined) this.cb.onNotice?.(noticeFor(state, ours.data))
      return
    }
    // gone: two checks in a row, so one odd response doesn't end the meeting
    if (this.seenRunning || Date.now() - this.startedAt > START_GRACE_MS) {
      if (++this.missing >= 2) this.finish()
    }
  }

  private async pollTranscript(final = false) {
    if (this.ended && !final) return
    let data: z.infer<typeof Transcript>
    try {
      data = Transcript.parse(await this.api('GET', `/transcripts/google_meet/${this.id}`))
    } catch {
      return // not started yet, or a blip: try again next tick
    }
    if (this.ended && !final) return // stopped while we waited
    const segments: VexaSegment[] = []
    for (const raw of data.segments) {
      const s = VexaSegment.safeParse(raw)
      if (s.success && s.data.text.trim()) segments.push(s.data)
    }
    if (!segments.length) return
    this.markJoined() // speech is coming in, so the bot is in the call

    // Vexa's `start` is wall-clock seconds; the board wants time since the call began
    if (this.t0 === undefined) {
      const started = data.start_time ? Date.parse(data.start_time.endsWith('Z') ? data.start_time : `${data.start_time}Z`) : NaN
      this.t0 = Number.isFinite(started) ? started : Math.min(...segments.map(s => s.start * 1000))
    }
    const t0 = this.t0
    const at = (s: VexaSegment) => Math.max(0, Math.round(s.start > 1e9 ? s.start * 1000 - t0 : s.start * 1000))

    // Confirmed lines keep their own ids. A revised one is sent again (the
    // transcript shows the new words); the controller judges each id once.
    for (const s of segments.filter(s => s.completed)) {
      const id = s.segment_id ?? `${s.start}`
      if (this.seen.get(id) === s.text) continue
      this.seen.set(id, s.text)
      this.cb.onSegment({ id, speaker: s.speaker || 'Someone', text: s.text.trim(), startMs: at(s), final: true })
    }

    // Drafts are re-cut on every poll (new ids, old ones dropped), so each speaker
    // gets one live line holding their current drafts, emptied when there are none.
    const drafts = new Map<string, VexaSegment[]>()
    for (const s of segments.filter(s => !s.completed)) {
      const who = s.speaker || 'Someone'
      drafts.set(who, [...(drafts.get(who) ?? []), s])
    }
    for (const who of new Set([...drafts.keys(), ...this.liveSpeakers])) {
      const mine = (drafts.get(who) ?? []).sort((a, b) => a.start - b.start)
      const text = mine.map(s => s.text.trim()).join(' ')
      const id = `live:${who}`
      if (this.seen.get(id) === text) continue
      this.seen.set(id, text)
      if (text) this.liveSpeakers.add(who)
      else this.liveSpeakers.delete(who)
      // an emptied draft is removed from the transcript
      this.cb.onSegment({ id, speaker: who, text, startMs: mine.length ? at(mine[0]) : 0, final: false })
    }
  }

  private failed(err: unknown) {
    if (++this.failures === FAILURES_BEFORE_NOTICE) {
      log(this.roomId, 'vexa', { event: 'status failing', error: errorText(err) })
      this.cb.onNotice?.('Can’t reach Vexa to check on the bot · still trying')
    }
  }

  private recovered() {
    if (this.failures >= FAILURES_BEFORE_NOTICE) this.cb.onNotice?.(undefined)
    this.failures = 0
  }

  private markJoined() {
    if (this.joined) return
    this.joined = true
    this.cb.onJoined()
  }

  private finish() {
    if (this.ended) return
    this.ended = true
    for (const stop of this.stopPolls) stop()
    // one last read so the final lines make it in, then wrap up
    void this.pollTranscript(true)
      .catch(() => {})
      .finally(() => this.cb.onEnded())
  }

  private async api(method: string, path: string, body?: unknown): Promise<unknown> {
    const res = await fetch(`${this.base}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-API-Key': env.VEXA_API_KEY ?? '' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`Vexa ${method} ${path}: ${res.status}`)
    const text = await res.text()
    return text ? JSON.parse(text) : {}
  }
}
