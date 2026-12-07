'use client'

import { useEffect, useRef } from 'react'
import Link from 'next/link'
import type { Note } from '@openroom/shared'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useRoom } from '@/lib/use-room'
import { Board } from './board'
import { flash, FocusProvider, useFocus } from './focus'
import { RoomHeader } from './room-header'
import { TranscriptPanel } from './transcript-panel'

/**
 * The live board people open from the link the bot posts in the call.
 *
 *   ┌ header: title ⌄ · live clock · status · people · copy link ───────────────┐
 *   │ transcript (what's said)   │ board (what it means)                        │
 *   │ turns, underlined quotes,  │ now discussing + agenda                      │
 *   │ Claude's activity          │ diagram · decisions · actions · options …    │
 *   │ [ask Claude …]             │                                              │
 *   └────────────────────────────┴──────────────────────────────────────────────┘
 *
 * Conversation on the left, what it turns into on the right: a new note flies
 * from the underlined words to its place on the board.
 */
export function RoomView({ roomId }: { roomId: string }) {
  const { room, missing } = useRoom(roomId)

  if (missing) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-4 text-center">
        <span className="eyebrow">Room {roomId}</span>
        <h1 className="text-[40px] font-semibold tracking-[-0.035em]">
          This board <span className="text-ink-3">isn&apos;t here.</span>
        </h1>
        <p className="max-w-[440px] text-[17px] text-ink-2">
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
      <div className="grid h-dvh grid-rows-[56px_1fr]">
        <div className="border-b bg-surface" />
        <div className="grid grid-cols-[400px_1fr]">
          <div className="space-y-4 border-r bg-plane p-5">
            {[0, 1, 2].map(i => (
              <Skeleton key={i} className="h-16 bg-fill" />
            ))}
          </div>
          <div className="canvas-dots p-6">
            <Skeleton className="mx-auto h-40 max-w-[1040px] bg-fill" />
          </div>
        </div>
      </div>
    )
  }

  return (
    <FocusProvider>
      <div className="grid h-dvh grid-rows-[56px_minmax(0,1fr)] overflow-hidden">
        <RoomHeader room={room} />
        <div className="grid min-h-0 grid-cols-[400px_minmax(0,1fr)]">
          <TranscriptPanel room={room} />
          <Board room={room} />
        </div>
      </div>
      <FlyingQuotes notes={room.notes} />
    </FocusProvider>
  )
}

/**
 * When a new note lands, its quote lifts off the transcript and flies to the
 * note on the board. Notes already there when the page loaded don't fly.
 */
function FlyingQuotes({ notes }: { notes: Note[] }) {
  const seen = useRef<Set<string> | null>(null)
  const { following } = useFocus()

  useEffect(() => {
    if (seen.current === null) {
      seen.current = new Set(notes.map(n => n.id))
      return
    }
    const fresh = notes.filter(n => !seen.current!.has(n.id))
    for (const n of fresh) seen.current.add(n.id)
    if (!fresh.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return

    // wait a frame so both ends are in the DOM
    requestAnimationFrame(() => fresh.forEach((n, i) => setTimeout(() => fly(n, following()), i * 160)))
  }, [notes, following])

  return null
}

function fly(note: Note, follow: boolean) {
  const from = document.querySelector(`[data-quote-note="${note.id}"]`)
  const to = document.querySelector(`[data-note="${note.id}"]`)
  if (!from || !to) return
  if (follow) to.scrollIntoView({ block: 'nearest' })
  const a = from.getBoundingClientRect()
  const b = to.getBoundingClientRect()
  if (!a.width || !b.width) return

  const ghost = document.createElement('div')
  ghost.textContent = note.quote
  Object.assign(ghost.style, {
    position: 'fixed',
    left: `${a.left}px`,
    top: `${a.top - 4}px`,
    maxWidth: '360px',
    zIndex: '50',
    pointerEvents: 'none',
    padding: '4px 8px',
    borderRadius: '8px',
    border: '1px solid var(--b-line-2)',
    background: 'var(--b-surface)',
    color: 'var(--b-ink)',
    font: '500 15px/1.4 var(--b-sans)',
    textDecoration: 'underline 2px var(--b-accent-bright)',
    textUnderlineOffset: '4px',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  } satisfies Partial<CSSStyleDeclaration>)
  document.body.appendChild(ghost)

  const dx = b.left + 12 - a.left
  const dy = b.top + 8 - a.top
  ghost
    .animate(
      [
        { transform: 'translate(0, 0) scale(1)', opacity: 0 },
        { transform: 'translate(0, -6px) scale(1.02)', opacity: 1, offset: 0.15 },
        { transform: `translate(${dx}px, ${dy}px) scale(0.92)`, opacity: 1, offset: 0.85 },
        { transform: `translate(${dx}px, ${dy}px) scale(0.9)`, opacity: 0 },
      ],
      { duration: 900, easing: 'cubic-bezier(.2,.7,.2,1)' },
    )
    .finished.then(() => {
      ghost.remove()
      flash(to)
    })
}
