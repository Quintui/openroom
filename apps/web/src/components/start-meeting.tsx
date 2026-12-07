'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Backdrop, Command, Composer } from './bright'
import { AGENT_URL } from '@/lib/use-room'

/** Home: paste a Google Meet link (the bot joins and posts the board link), or replay the demo meeting. */
export function StartMeeting() {
  const router = useRouter()
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()

  async function start(body: Record<string, unknown>) {
    setBusy(true)
    setError(undefined)
    try {
      const res = await fetch(`${AGENT_URL}/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? res.statusText)
      router.push(json.url)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
    }
  }

  return (
    <div className="b-root b-app">
      <main className="b-main or-home">
        <Backdrop field="garden" mode="halftone" anchor="bottom-right" />
        <div className="or-home-inner">
          <h1 className="b-headline">
            A live board for <span className="b-quiet">your next call.</span>
          </h1>
          <Composer
            value={url}
            onChange={setUrl}
            busy={busy}
            placeholder="Paste a Google Meet link"
            onSend={() => start({ source: 'vexa', meetingUrl: url.trim(), title: 'Team meeting' })}
          />
          {error && <p className="or-error">{error}</p>}
          <div className="b-eyebrow">Or try it without a call</div>
          <div className="or-home-cmds">
            <Command icon="play" onClick={() => start({ source: 'mock', title: 'Mobile checkout launch' })}>
              Replay a demo meeting
            </Command>
            <Command icon="bolt" onClick={() => start({ source: 'mock', title: 'Mobile checkout launch', speed: 3 })}>
              Replay at 3× speed
            </Command>
          </div>
        </div>
      </main>
    </div>
  )
}
