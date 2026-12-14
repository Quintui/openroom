import type { MeetingCallbacks, MeetingSource } from './types.ts'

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
 * Vexa 0.12 has no way to post in the meeting chat, so postChat only tries
 * once: share the board link from the board's Share button.
 */

type VexaSegment = {
  segment_id?: string
  speaker?: string | null
  text: string
  start: number
  completed?: boolean
}

const POLL_MS = 1000
const STATUS_MS = 5000
/** A bot that never shows up as running within this window failed to start. */
const START_GRACE_MS = 60_000
/** Leave once everyone else has gone for this long. */
const LEFT_ALONE_MS = 2 * 60_000

/** One line for the room header while the bot is outside the call. */
function noticeFor(status: string, bot: Record<string, unknown>): string | undefined {
  const data = (bot.data ?? {}) as { meet_respawn?: { attempts?: { detail?: string; refused?: boolean }[] } }
  const attempts = data.meet_respawn?.attempts ?? []
  const refused = attempts.filter(a => a.refused || /refused/i.test(a.detail ?? '')).length
  if (status === 'awaiting_admission') {
    return refused
      ? `Meet turned the bot away ${refused}× · now knocking again, admit “openroom” in Meet`
      : 'Waiting in the lobby · admit “openroom” in Meet'
  }
  if (refused) return `Meet turned the bot away ${refused}× · Vexa is retrying`
  return undefined
}

export function meetIdFromUrl(url: string) {
  const m = url.match(/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})/i)
  if (!m) throw new Error(`Not a Google Meet link: ${url}`)
  return m[1].toLowerCase()
}

export class VexaMeeting implements MeetingSource {
  private base = process.env.VEXA_API_URL ?? 'http://localhost:8056'
  private key = process.env.VEXA_API_KEY ?? ''
  /** optional ISO code (e.g. "ru"); without it Vexa detects the language itself */
  private language = process.env.VEXA_LANGUAGE || undefined
  private id: string
  private poll?: NodeJS.Timeout
  private statusPoll?: NodeJS.Timeout
  private startedAt = 0
  private seenRunning = false
  private missing = 0
  private joined = false
  private ended = false
  private seen = new Map<string, string>() // segment id → last text sent
  private liveSpeakers = new Set<string>() // speakers with a live draft line showing
  /** when the call started (ms since epoch): Vexa's segment times are wall-clock */
  private t0?: number

  constructor(
    private cb: MeetingCallbacks,
    meetingUrl: string,
  ) {
    this.id = meetIdFromUrl(meetingUrl)
  }

  async start() {
    try {
      await this.api('POST', '/bots', {
        platform: 'google_meet',
        native_meeting_id: this.id,
        bot_name: 'openroom',
        ...(this.language && { language: this.language }),
        automatic_leave: { max_time_left_alone: LEFT_ALONE_MS },
      })
    } catch (err) {
      // a bot is already on this call (e.g. the server restarted): follow that one
      if (!/: 409 /.test(String(err))) throw err
    }
    this.startedAt = Date.now()
    this.poll = setInterval(() => void this.pollTranscript(), POLL_MS)
    this.statusPoll = setInterval(() => void this.pollStatus(), STATUS_MS)
  }

  async postChat(text: string) {
    try {
      await this.api('POST', `/bots/google_meet/${this.id}/chat`, { text })
    } catch {
      console.warn('[vexa] this Vexa can’t post in the meeting chat; share the board link by hand')
    }
  }

  async stop() {
    this.ended = true
    clearInterval(this.poll)
    clearInterval(this.statusPoll)
    await this.api('DELETE', `/bots/google_meet/${this.id}`).catch(() => {})
  }

  /** Our bot's entry in /bots/status. The schema isn't documented, so match loosely. */
  private async pollStatus() {
    if (this.ended) return
    let data: Record<string, unknown>
    try {
      data = await this.api('GET', '/bots/status')
    } catch {
      return // a blip: try again
    }
    const list = [data.running_bots, data.running].find(Array.isArray) as Record<string, unknown>[] | undefined
    const ours = (list ?? []).find(b => JSON.stringify(b).includes(this.id))
    if (ours) {
      this.seenRunning = true
      this.missing = 0
      const status = String(ours.status ?? ours.meeting_status ?? '')
      if (status === 'active') this.markJoined()
      else if (!this.joined) this.cb.onNotice?.(noticeFor(status, ours))
      return
    }
    // gone: two checks in a row, so one odd response doesn't end the meeting
    if (this.seenRunning || Date.now() - this.startedAt > START_GRACE_MS) {
      if (++this.missing >= 2) this.finish()
    }
  }

  private async pollTranscript(final = false) {
    if (this.ended && !final) return
    let data: { segments?: VexaSegment[]; start_time?: string | null }
    try {
      data = await this.api('GET', `/transcripts/google_meet/${this.id}`)
    } catch {
      return // not started yet, or a blip: try again next tick
    }
    const segments = (data.segments ?? []).filter(s => s.text?.trim())
    if (!segments.length) return
    this.markJoined() // speech is coming in, so the bot is in the call

    // Vexa's `start` is wall-clock seconds; the board wants time since the call began
    if (this.t0 === undefined) {
      const started = data.start_time ? Date.parse(data.start_time.endsWith('Z') ? data.start_time : `${data.start_time}Z`) : NaN
      this.t0 = Number.isFinite(started) ? started : Math.min(...segments.map(s => s.start * 1000))
    }
    const at = (s: VexaSegment) => Math.max(0, Math.round(s.start > 1e9 ? s.start * 1000 - this.t0! : s.start * 1000))

    // Confirmed lines keep their own ids.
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

  private markJoined() {
    if (this.joined) return
    this.joined = true
    this.cb.onJoined()
  }

  private finish() {
    if (this.ended) return
    this.ended = true
    clearInterval(this.statusPoll)
    // one last read so the final lines make it in, then wrap up
    void this.pollTranscript(true)
      .catch(() => {})
      .finally(() => {
        clearInterval(this.poll)
        this.cb.onEnded()
      })
  }

  private async api(method: string, path: string, body?: unknown) {
    const res = await fetch(`${this.base}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-API-Key': this.key },
      body: body ? JSON.stringify(body) : undefined,
    })
    if (!res.ok) throw new Error(`Vexa ${method} ${path}: ${res.status} ${await res.text()}`)
    const text = await res.text()
    return text ? JSON.parse(text) : {}
  }
}
