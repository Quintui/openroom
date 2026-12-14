'use client'

import { useRouter } from 'next/navigation'
import { useState, type ChangeEvent, type FormEvent } from 'react'
import { ArrowRight, FastForward, Loader2, Play, Video } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Field, FieldGroup } from '@/components/ui/field'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { createRoom } from '@/lib/use-room'
import { MeetingList } from './meeting-list'
import { BoardArt, Wordmark } from './brand'

const MEET: RegExp = /meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/
type Mode = 'meet' | 'demo' | 'fast'

export function StartMeeting(): React.JSX.Element {
  return (
    <main className="min-h-dvh bg-paper px-4 pb-16 sm:px-8">
      <div className="mx-auto max-w-5xl">
        <header className="flex h-24 items-center sm:h-28">
          <Wordmark />
        </header>
        <section className="workspace-card relative isolate overflow-hidden p-6 sm:p-10 md:p-12">
          <div className="canvas-dots absolute inset-y-0 right-0 -z-10 hidden w-1/2 mask-l-from-40% lg:block" />
          <BoardArt className="absolute top-1/2 right-6 -z-10 hidden w-[36%] -translate-y-1/2 lg:block" />
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Start a meeting</h1>
          <p className="mt-3 max-w-md text-pretty leading-6 text-muted-foreground">
            Invite Claude to your Google Meet to capture decisions, action items and diagrams on a shared whiteboard.
          </p>
          <LaunchControls />
        </section>
        <MeetingList />
      </div>
    </main>
  )
}

function LaunchControls(): React.JSX.Element {
  const router: ReturnType<typeof useRouter> = useRouter()
  const [url, setUrl]: [string, (value: string) => void] = useState('')
  const [busy, setBusy]: [Mode | null, (mode: Mode | null) => void] = useState<Mode | null>(null)
  const [error, setError]: [string, (message: string) => void] = useState('')

  async function start(mode: Mode): Promise<void> {
    if (busy) return
    if (mode === 'meet' && !MEET.test(url)) {
      setError('Paste a Google Meet link like meet.google.com/abc-defg-hij.')
      return
    }
    setBusy(mode)
    setError('')
    try {
      const room: Awaited<ReturnType<typeof createRoom>> = await createRoom(
        mode === 'meet'
          ? { source: 'recall', meetingUrl: url.trim(), title: 'Team meeting' }
          : { source: 'mock', title: 'Mobile checkout launch', speed: mode === 'fast' ? 3 : 1 },
      )
      router.push(room.url)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(null)
    }
  }

  return (
    <form
      className="mt-7 max-w-lg"
      onSubmit={(event: FormEvent<HTMLFormElement>): void => {
        event.preventDefault()
        void start('meet')
      }}
    >
      <FieldGroup className="gap-3">
        <Field data-invalid={!!error}>
          <div className="flex flex-col gap-2 sm:flex-row">
            <InputGroup className="h-12">
              <InputGroupAddon>
                <Video className="size-5" />
              </InputGroupAddon>
              <InputGroupInput
                name="meeting"
                inputMode="url"
                aria-label="Google Meet link"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={!!error}
                placeholder="meet.google.com/abc-defg-hij"
                value={url}
                onChange={(event: ChangeEvent<HTMLInputElement>): void => {
                  setUrl(event.target.value)
                  setError('')
                }}
              />
            </InputGroup>
            <Button type="submit" size="lg" className="h-12 px-5" disabled={!!busy}>
              {busy === 'meet' && <Loader2 className="animate-spin" />} Join call <ArrowRight data-icon="inline-end" />
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-sm">
              {error}
            </p>
          )}
        </Field>
        <div className="-ml-2 flex flex-wrap items-center gap-1">
          <Button type="button" variant="ghost" disabled={!!busy} onClick={(): void => void start('demo')}>
            {busy === 'demo' ? <Loader2 className="animate-spin" /> : <Play data-icon="inline-start" />} Replay a demo
          </Button>
          <span className="h-4 border-l" />
          <Button type="button" variant="ghost" disabled={!!busy} onClick={(): void => void start('fast')}>
            {busy === 'fast' ? <Loader2 className="animate-spin" /> : <FastForward data-icon="inline-start" />} 3× speed
          </Button>
        </div>
      </FieldGroup>
    </form>
  )
}
