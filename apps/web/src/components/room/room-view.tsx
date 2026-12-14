'use client'

import { useEffect, useRef } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import type { Note } from '@openroom/shared'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useRoom } from '@/lib/use-room'
import { FocusProvider, useFocus, type BoardApi } from './focus'
import { RoomHeader } from './room-header'
import { TranscriptPanel } from './transcript-panel'

// tldraw needs the browser
const Whiteboard = dynamic(() => import('./whiteboard/whiteboard'), {
  ssr: false,
  loading: () => <div className="canvas-dots" />,
})

/**
 * The live board people open from the link the bot posts in the call.
 *
 *   ┌ header: title ⌄ · live clock · status · people · copy link ───────────────┐
 *   │ transcript (what's said)   │ whiteboard (what it means, tldraw)           │
 *   │ turns, underlined quotes,  │ stickies by topic · sorted clusters ·        │
 *   │ Claude's activity          │ diagram · options · timeline, Claude's cursor│
 *   │ [ask Claude …]             │ [tools]                  [zoom · follow]     │
 *   └────────────────────────────┴──────────────────────────────────────────────┘
 *
 * Conversation on the left, what it turns into on the right: a new sticky's
 * words lift off the transcript and fly to it on the whiteboard.
 */
export function RoomView({ roomId }: { roomId: string }) {
  const { room, missing } = useRoom(roomId)

  if (missing) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-3 text-center">
        <span className="font-mono text-xs text-muted-foreground">room {roomId}</span>
        <h1 className="text-3xl font-semibold tracking-tight">This board isn&apos;t here</h1>
        <p className="max-w-[420px] text-sm text-muted-foreground">
          The meeting may have ended, or the openroom server restarted (rooms live in memory).
        </p>
        <Button asChild className="mt-2">
          <Link href="/">Start a new board</Link>
        </Button>
      </div>
    )
  }

  if (!room) {
    return (
      <div className="grid h-dvh grid-rows-[48px_1fr]">
        <div className="border-b" />
        <div className="grid grid-cols-[380px_1fr]">
          <div className="space-y-4 border-r bg-sidebar p-4">
            {[0, 1, 2].map(i => (
              <Skeleton key={i} className="h-16" />
            ))}
          </div>
          <div className="canvas-dots" />
        </div>
      </div>
    )
  }

  return (
    <FocusProvider>
      <div className="grid h-dvh grid-rows-[48px_minmax(0,1fr)] overflow-hidden">
        <RoomHeader room={room} />
        <div className="grid min-h-0 grid-cols-[380px_minmax(0,1fr)]">
          <TranscriptPanel room={room} />
          <Whiteboard room={room} />
        </div>
      </div>
      <FlyingQuotes notes={room.notes} />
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
      seen.current = new Set(notes.map(n => n.id))
      return
    }
    const fresh = notes.filter(n => !seen.current!.has(n.id))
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
