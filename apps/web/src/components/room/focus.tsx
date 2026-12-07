'use client'

import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'

/**
 * Links the board and the transcript. Hover anything on the board and the
 * words it came from light up in the transcript; hover an underlined quote and
 * its note lights up on the board. Click to scroll the other side to it.
 *
 * It also tracks "follow": while nobody is scrolling the board by hand, the
 * board scrolls to whatever Claude just changed.
 */
type Focus = { segmentIds: string[]; noteId?: string } | null

type Ctx = {
  focus: Focus
  setFocus: (f: Focus) => void
  /** scroll the transcript to a segment and flash it */
  revealSegment: (segmentId: string) => void
  /** scroll the board to an element ([data-note], [data-block]) and flash it */
  revealOnBoard: (selector: string) => void
  /** call on manual board scrolling; pauses follow for a while */
  touchBoard: () => void
  following: () => boolean
}

const FocusContext = createContext<Ctx | null>(null)

const FOLLOW_PAUSE_MS = 12_000

export function flash(el: Element | null) {
  if (!(el instanceof HTMLElement) || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  el.animate(
    [
      { backgroundColor: 'var(--b-accent-soft)' },
      { backgroundColor: 'var(--b-accent-soft)', offset: 0.35 },
      { backgroundColor: 'transparent' },
    ],
    { duration: 1400, easing: 'cubic-bezier(.2,.7,.2,1)' },
  )
}

export function FocusProvider({ children }: { children: React.ReactNode }) {
  const [focus, setFocus] = useState<Focus>(null)
  const lastTouch = useRef(0)

  const revealSegment = useCallback((segmentId: string) => {
    const el = document.querySelector(`[data-seg="${segmentId}"]`)
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    flash(el)
  }, [])

  const revealOnBoard = useCallback((selector: string) => {
    const el = document.querySelector(selector)
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    flash(el)
  }, [])

  const value = useMemo<Ctx>(
    () => ({
      focus,
      setFocus,
      revealSegment,
      revealOnBoard,
      touchBoard: () => {
        lastTouch.current = Date.now()
      },
      following: () => Date.now() - lastTouch.current > FOLLOW_PAUSE_MS,
    }),
    [focus, revealSegment, revealOnBoard],
  )
  return <FocusContext.Provider value={value}>{children}</FocusContext.Provider>
}

export function useFocus() {
  const ctx = useContext(FocusContext)
  if (!ctx) throw new Error('useFocus outside FocusProvider')
  return ctx
}

/** Props that make an element light up its source words on hover and jump there on click. */
export function useSourceLink(segmentIds: string[], noteId?: string) {
  const { setFocus, revealSegment, focus } = useFocus()
  const active = !!focus && (noteId ? focus.noteId === noteId : segmentIds.some(id => focus.segmentIds.includes(id)))
  return {
    active,
    props: {
      onMouseEnter: () => setFocus({ segmentIds, noteId }),
      onMouseLeave: () => setFocus(null),
      onClick: () => segmentIds[0] && revealSegment(segmentIds[0]),
    },
  }
}
