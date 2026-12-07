'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { ArrowRight, Link2, Loader2, MessageSquareText, Play, Presentation, Zap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { createRoom } from '@/lib/use-room'
import { Backdrop } from './bright'
import { Logo } from './room/room-header'

const MEET = /meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/

const STEPS = [
  { icon: Link2, title: 'Paste a Meet link', text: 'openroom joins the call as a guest and listens.' },
  { icon: MessageSquareText, title: 'It posts one link', text: 'Everyone in the call opens the board from the chat.' },
  { icon: Presentation, title: 'The board fills in', text: 'Topics, decisions, actions and a diagram, as you talk.' },
]

/** Home: paste a Google Meet link (the bot joins and posts the board link), or replay the demo meeting. */
export function StartMeeting() {
  const router = useRouter()
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string>()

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
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-surface">
      <Backdrop field="garden" mode="halftone" anchor="bottom-right" size={0.62} strength={0.32} />

      <header className="relative z-10 flex h-14 items-center gap-2 px-6">
        <Logo />
        <span className="text-[15px] font-semibold tracking-[-0.02em]">openroom</span>
        <span className="eyebrow ml-3 text-ink-3">Open source</span>
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-[720px] flex-1 flex-col justify-center px-6 pb-24">
        <span className="eyebrow">A meeting bot that draws along</span>
        <h1 className="mt-4 text-[56px] leading-[1.02] font-semibold tracking-[-0.04em] text-balance">
          A live board for <span className="text-ink-3">your next call.</span>
        </h1>
        <p className="mt-5 max-w-[560px] text-[17px] leading-snug text-ink-2">
          Add openroom to a Google Meet. It listens, and turns the conversation into decisions, action items, a
          diagram and a timeline that everyone in the call can see.
        </p>

        <form
          className="mt-8 flex items-center gap-2 rounded-2xl border border-input bg-surface/85 p-2 backdrop-blur-md transition-colors focus-within:border-ring"
          onSubmit={e => {
            e.preventDefault()
            if (validUrl) void start('meet', { source: 'vexa', meetingUrl: url.trim(), title: 'Team meeting' })
          }}
        >
          <Link2 className="ml-2 size-5 shrink-0 text-ink-3" />
          <Input
            value={url}
            onChange={e => setUrl(e.target.value)}
            placeholder="meet.google.com/abc-defg-hij"
            className="h-11 border-0 bg-transparent px-1 text-[17px] shadow-none focus-visible:ring-0 dark:bg-transparent"
            aria-label="Google Meet link"
          />
          <Button type="submit" className="h-10 gap-1.5 px-4 text-[15px]" disabled={!validUrl || !!busy}>
            {busy === 'meet' ? <Loader2 className="animate-spin" /> : null}
            Join the call
            <ArrowRight />
          </Button>
        </form>
        {error && <p className="mt-3 text-[15px] text-bad">{error}</p>}

        <div className="mt-8 flex flex-wrap items-center gap-2">
          <span className="eyebrow mr-2">Or try it without a call</span>
          <Button
            variant="outline"
            className="h-9 gap-2 border-line-2 bg-surface/85 text-[15px]"
            disabled={!!busy}
            onClick={() => void start('demo', { source: 'mock', title: 'Mobile checkout launch' })}
          >
            {busy === 'demo' ? <Loader2 className="animate-spin" /> : <Play />}
            Replay a demo meeting
          </Button>
          <Button
            variant="ghost"
            className="h-9 gap-2 text-[15px] text-ink-2"
            disabled={!!busy}
            onClick={() => void start('fast', { source: 'mock', title: 'Mobile checkout launch', speed: 3 })}
          >
            {busy === 'fast' ? <Loader2 className="animate-spin" /> : <Zap />}
            At 3× speed
          </Button>
        </div>

        <ol className="mt-16 grid grid-cols-3 gap-6 border-t pt-6">
          {STEPS.map(({ icon: Icon, title, text }, i) => (
            <li key={title}>
              <span className="eyebrow flex items-center gap-2 text-ink-3">
                <Icon className="size-4" /> 0{i + 1}
              </span>
              <div className="mt-2 text-[15px] font-semibold">{title}</div>
              <p className="mt-1 text-[14px] leading-snug text-ink-2">{text}</p>
            </li>
          ))}
        </ol>
      </main>
    </div>
  )
}
