'use client'

import { useRouter } from 'next/navigation'
import { useCallback, useState } from 'react'
import { ArrowRight, Link2, Loader2, Play } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { createRoom } from '@/lib/use-room'
import { MeetingList } from './meeting-list'
import { Logo } from './room/room-header'

const MEET = /meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/

const STEPS = [
  { title: 'Paste a Meet link', text: 'openroom joins the call as a guest and listens.' },
  { title: 'Share one link', text: 'It posts the board link in the call chat.' },
  { title: 'Watch it fill in', text: 'Decisions, actions and diagrams appear as you talk.' },
]

/**
 * Home: paste a Google Meet link (the bot joins and posts the board link), or
 * replay the demo meeting. Below it, every past meeting with its saved board.
 */
export function StartMeeting() {
  const router = useRouter()
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string>()
  // with past meetings, the list replaces the how-it-works steps
  const [meetings, setMeetings] = useState(0)
  const onLoaded = useCallback((n: number) => setMeetings(n), [])

  async function start(key: string, body: Record<string, unknown>) {
    setBusy(key)
    setError(undefined)
    try {
      const { url } = await createRoom(body)
      router.push(url)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(null)
    }
  }

  const validUrl = MEET.test(url)

  return (
    <div className="relative flex min-h-dvh flex-col overflow-x-hidden">
      {/* the board's dot grid, fading out towards the edges */}
      <div className="canvas-dots pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_60%_55%_at_50%_42%,black,transparent)]" />

      <header className="relative z-10 flex h-14 items-center gap-2.5 px-6">
        <Logo />
        <span className="text-[15px] font-semibold tracking-tight">openroom</span>
        <Badge variant="outline" className="ml-1 rounded-full text-muted-foreground">
          Open source
        </Badge>
      </header>

      <main
        className={`relative z-10 mx-auto flex w-full max-w-xl flex-col items-center justify-center px-6 text-center ${meetings ? 'min-h-[68dvh] pb-12' : 'flex-1 pb-28'}`}
      >
        <Badge variant="outline" className="animate-rise h-7 gap-2 rounded-full bg-background px-3 text-muted-foreground">
          <span className="size-1.5 rounded-full bg-claude" />
          Claude joins your Google Meet
        </Badge>
        <h1 className="animate-rise mt-6 text-5xl leading-[1.05] font-semibold tracking-[-0.035em] text-balance">
          A live whiteboard for every meeting
        </h1>
        <p className="animate-rise mt-4 max-w-md text-base leading-relaxed text-pretty text-muted-foreground">
          openroom listens to the call and draws along: decisions, action items and diagrams, on a board everyone
          can edit.
        </p>

        <form
          className="animate-rise mt-8 flex w-full items-center gap-1 rounded-xl border bg-background p-1.5 shadow-xs transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/20"
          onSubmit={e => {
            e.preventDefault()
            if (validUrl) void start('meet', { source: 'recall', meetingUrl: url.trim(), title: 'Team meeting' })
          }}
        >
          <Link2 className="ml-2 size-4 shrink-0 text-muted-foreground" />
          <Input
            value={url}
            onChange={e => setUrl(e.target.value)}
            placeholder="meet.google.com/abc-defg-hij"
            className="h-9 border-0 bg-transparent px-1.5 shadow-none focus-visible:ring-0 dark:bg-transparent"
            aria-label="Google Meet link"
          />
          <Button type="submit" size="lg" className="px-3.5" disabled={!validUrl || !!busy}>
            {busy === 'meet' && <Loader2 className="animate-spin" />}
            Join call
            <ArrowRight />
          </Button>
        </form>
        {error && <p className="mt-3 text-sm text-destructive">{error}</p>}

        <div className="animate-rise mt-5 flex items-center gap-2 text-sm text-muted-foreground">
          <span>No call handy?</span>
          <Button
            variant="secondary"
            size="sm"
            disabled={!!busy}
            onClick={() => void start('demo', { source: 'mock', title: 'Mobile checkout launch' })}
          >
            {busy === 'demo' ? <Loader2 className="animate-spin" /> : <Play />}
            Replay a demo
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="text-muted-foreground"
            disabled={!!busy}
            onClick={() => void start('fast', { source: 'mock', title: 'Mobile checkout launch', speed: 3 })}
          >
            {busy === 'fast' && <Loader2 className="animate-spin" />}
            3× speed
          </Button>
        </div>
      </main>

      <MeetingList onLoaded={onLoaded} />

      <footer className={`relative z-10 mx-auto grid w-full max-w-3xl grid-cols-3 gap-8 px-6 pb-12 ${meetings ? 'hidden' : ''}`}>
        {STEPS.map((s, i) => (
          <div key={s.title} className="text-sm">
            <div className="flex items-center gap-2 font-medium">
              <span className="flex size-5 items-center justify-center rounded-full border font-mono text-[11px] text-muted-foreground">
                {i + 1}
              </span>
              {s.title}
            </div>
            <p className="mt-1.5 pl-7 leading-snug text-muted-foreground">{s.text}</p>
          </div>
        ))}
      </footer>
    </div>
  )
}
