import type { MeetingCallbacks, MeetingSource } from './types.ts'

/**
 * Vexa (github.com/Vexa-ai/vexa, Apache-2.0): a self-hosted bot that joins
 * Google Meet with headless Chrome and transcribes each speaker.
 *
 * Flow (docs.vexa.ai):
 *   POST   /bots                                  start a bot for a meeting
 *   GET    /transcripts/google_meet/{id}          segments; drafts have completed=false
 *   POST   /bots/google_meet/{id}/chat            post in the meeting chat (Vexa main branch only)
 *   DELETE /bots/google_meet/{id}                 leave
 *
 * Polling instead of the /ws socket: the socket is on main but 404s on some builds.
 * NOT yet tested against a live Vexa. See README → Meeting connection.
 */

type VexaSegment = {
  segment_id?: string
  speaker?: string | null
  text: string
  start: number
  completed?: boolean
}

const POLL_MS = 1000

export function meetIdFromUrl(url: string) {
  const m = url.match(/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})/i)
  if (!m) throw new Error(`Not a Google Meet link: ${url}`)
  return m[1].toLowerCase()
}

export class VexaMeeting implements MeetingSource {
  private base = process.env.VEXA_API_URL ?? 'http://localhost:8056'
  private key = process.env.VEXA_API_KEY ?? ''
  private id: string
  private poll?: NodeJS.Timeout
  private joined = false
  private seen = new Map<string, string>() // segment id → last text sent

  constructor(
    private cb: MeetingCallbacks,
    meetingUrl: string,
  ) {
    this.id = meetIdFromUrl(meetingUrl)
  }

  async start() {
    await this.api('POST', '/bots', {
      platform: 'google_meet',
      native_meeting_id: this.id,
      bot_name: 'openroom',
    })
    this.poll = setInterval(() => void this.pollTranscript(), POLL_MS)
  }

  /** The bot may still be in the lobby, so retry until the host has let it in. */
  async postChat(text: string) {
    for (let attempt = 0; attempt < 30; attempt++) {
      try {
        await this.api('POST', `/bots/google_meet/${this.id}/chat`, { text })
        return
      } catch {
        await new Promise(r => setTimeout(r, 5000))
      }
    }
    console.warn('[vexa] could not post the board link in chat; paste it by hand')
  }

  async stop() {
    clearInterval(this.poll)
    await this.api('DELETE', `/bots/google_meet/${this.id}`).catch(() => {})
  }

  private async pollTranscript() {
    let data: { segments?: VexaSegment[] }
    try {
      data = await this.api('GET', `/transcripts/google_meet/${this.id}`)
    } catch {
      return // not admitted yet, or a blip: try again next tick
    }
    if (!this.joined) {
      this.joined = true
      this.cb.onJoined()
    }
    for (const s of data.segments ?? []) {
      const id = s.segment_id ?? `${s.start}`
      const key = `${s.completed ? 'final' : 'draft'}:${s.text}`
      if (this.seen.get(id) === key) continue
      this.seen.set(id, key)
      this.cb.onSegment({
        id,
        speaker: s.speaker || 'Someone',
        text: s.text.trim(),
        startMs: Math.round(s.start * 1000),
        final: Boolean(s.completed),
      })
    }
  }

  private async api(method: string, path: string, body?: unknown) {
    const res = await fetch(`${this.base}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-API-Key': this.key },
      body: body ? JSON.stringify(body) : undefined,
    })
    if (!res.ok) throw new Error(`Vexa ${method} ${path}: ${res.status} ${await res.text()}`)
    return res.status === 204 ? {} : res.json()
  }
}
