'use client'

import { useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import type { Note, Room } from '@openroom/shared'
import { FileText, PanelsTopLeft } from 'lucide-react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { MeetingNotes } from './meeting-notes'
import { BoardSummary } from './board-summary'
import { cn } from '@/lib/utils'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useRoom } from '@/lib/use-room'
import { FocusProvider, useFocus, type BoardApi } from './focus'
import { RoomHeader } from './room-header'
import { TranscriptPanel } from './transcript-panel'

// tldraw needs the browser
const Whiteboard = dynamic(() => import('./whiteboard/whiteboard'), {
  ssr: false,
  loading: () => <div className="canvas-dots flex-1" />,
})

export function RoomView({ roomId }: { roomId: string }): React.JSX.Element {
  const { room, missing }: ReturnType<typeof useRoom> = useRoom(roomId)
  if (missing) {
    return (
      <Empty className="canvas-dots min-h-dvh">
        <EmptyHeader>
          <EmptyTitle>Board unavailable</EmptyTitle>
          <EmptyDescription>Check the link or find a saved meeting in your workspace.</EmptyDescription>
        </EmptyHeader>
        <Button asChild>
          <Link href="/">Back to meetings</Link>
        </Button>
      </Empty>
    )
  }
  if (!room) {
    return (
      <div className="flex h-dvh flex-col" role="status" aria-label="Opening board…">
        <div className="border-b p-4">
          <Skeleton className="h-8 w-64" />
        </div>
        <div className="flex min-h-0 flex-1">
          <div className="canvas-dots flex-1" />
          <div className="hidden w-100 flex-col gap-6 border-l p-5 lg:flex">
            <Skeleton className="h-6 w-32" />
            <Skeleton className="h-20" />
            <Skeleton className="h-28" />
          </div>
        </div>
      </div>
    )
  }
  return <Workspace room={room} />
}

// Mounted only after the browser receives its first room snapshot.
function Workspace({ room }: { room: Room }): React.JSX.Element {
  const [panelOpen, setPanelOpen]: [boolean, (value: boolean) => void] = useState(
    (): boolean => window.matchMedia('(min-width: 1024px)').matches,
  )
  const [artifact, setArtifact]: [string, (value: string) => void] = useState('board')
  const [feed, setFeed]: [string, (value: string) => void] = useState('transcript')

  function ask(): void {
    setPanelOpen(true)
    setFeed('claude')
    requestAnimationFrame((): void => document.getElementById('meeting-ask')?.focus())
  }

  return (
    <FocusProvider
      showBoard={(): void => {
        setArtifact('board')
        if (window.matchMedia('(max-width: 1023px)').matches) setPanelOpen(false)
      }}
      showTranscript={(): void => setFeed('transcript')}
    >
      <div className="flex h-dvh flex-col overflow-hidden">
        <RoomHeader room={room} panelOpen={panelOpen} togglePanel={(): void => setPanelOpen(!panelOpen)} />
        <div className="relative flex min-h-0 flex-1">
          <Tabs value={artifact} onValueChange={setArtifact} className="min-w-0 flex-1 gap-0">
            <div className="flex h-14 shrink-0 items-center gap-3 border-b px-3 sm:px-5">
              <TabsList aria-label="Meeting views">
                <TabsTrigger value="board">
                  <PanelsTopLeft />
                  Board
                </TabsTrigger>
                <TabsTrigger value="notes">
                  <FileText />
                  Notes
                </TabsTrigger>
              </TabsList>
              <BoardSummary room={room} />
            </div>
            <div className="relative isolate min-h-0 flex-1">
              <TabsContent
                value="board"
                forceMount
                className="absolute inset-0 flex data-[state=inactive]:invisible data-[state=inactive]:flex data-[state=inactive]:opacity-0"
              >
                <Whiteboard room={room} onAsk={ask} />
              </TabsContent>
              <TabsContent value="notes" className="absolute inset-0 overflow-y-auto bg-background">
                <MeetingNotes room={room} />
              </TabsContent>
            </div>
          </Tabs>
          <div
            id="conversation"
            className={cn(
              'absolute inset-y-0 right-0 z-20 flex w-full max-w-100 shrink-0 lg:static lg:w-[clamp(22rem,28vw,25rem)]',
              !panelOpen && 'hidden',
            )}
          >
            <TranscriptPanel room={room} visible={panelOpen} feed={feed} setFeed={setFeed} />
          </div>
        </div>
        {panelOpen && artifact === 'board' && feed === 'transcript' && <FlyingQuotes notes={room.notes} />}
      </div>
    </FocusProvider>
  )
}

/**
 * When a new note lands, its quote lifts off the transcript and flies to its
 * sticky on the whiteboard (tracking the sticky while the camera moves).
 * Notes already there when the page loaded don't fly.
 */
function FlyingQuotes({ notes }: { notes: Note[] }) {
  const seen = useRef<Set<string> | null>(null)
  const { boardApi } = useFocus()

  useEffect(() => {
    if (seen.current === null) {
      seen.current = new Set(notes.map((n) => n.id))
      return
    }
    const fresh = notes.filter((n) => !seen.current!.has(n.id))
    for (const n of fresh) seen.current.add(n.id)
    if (!fresh.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    requestAnimationFrame(() => fresh.forEach((n, i) => setTimeout(() => fly(n, boardApi.current), i * 160)))
  }, [notes, boardApi])

  return null
}

function fly(note: Note, board: BoardApi | null, tries = 0) {
  const from = document.querySelector(`[data-quote-note="${note.id}"]`)
  if (!from || !board) return
  const a = from.getBoundingClientRect()
  if (!a.width) return
  // the sticky arrives over the sync socket a moment after the note: wait for it
  if (!board.rectOf(note.id)) {
    if (tries < 40) setTimeout(() => fly(note, board, tries + 1), 25)
    return
  }

  const ghost = document.createElement('div')
  ghost.textContent = note.quote
  Object.assign(ghost.style, {
    position: 'fixed',
    left: '0px',
    top: '0px',
    maxWidth: '360px',
    zIndex: '50',
    pointerEvents: 'none',
    padding: '4px 10px',
    borderRadius: '8px',
    border: '1px solid var(--border)',
    background: 'var(--background)',
    boxShadow: '0 4px 16px -4px oklch(0 0 0 / 0.12)',
    color: 'var(--foreground)',
    font: '500 14px/1.4 var(--font-sans)',
    textDecoration: 'underline 1.5px var(--claude)',
    textUnderlineOffset: '4px',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    willChange: 'transform, opacity',
  } satisfies Partial<CSSStyleDeclaration>)
  document.body.appendChild(ghost)

  const DURATION = 950
  const start = performance.now()
  const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / DURATION)
    // the sticky moves while the camera follows: aim at where it is right now
    const b = board.rectOf(note.id)
    const to = b ? { x: b.left + 14, y: b.top + 14 } : { x: a.left, y: a.top }
    const e = ease(t)
    const x = a.left + (to.x - a.left) * e
    const y = a.top - 4 + (to.y - a.top + 4) * e - Math.sin(Math.PI * e) * 40
    ghost.style.transform = `translate(${x}px, ${y}px) scale(${1 - 0.1 * e})`
    ghost.style.opacity = String(t < 0.12 ? t / 0.12 : t > 0.85 ? (1 - t) / 0.15 : 1)
    if (t < 1) requestAnimationFrame(step)
    else ghost.remove()
  }
  requestAnimationFrame(step)
}
