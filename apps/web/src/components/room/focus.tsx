'use client'

import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'
import type { ActivityTarget } from '@openroom/shared'

/**
 * Links the whiteboard and the transcript. Hover a sticky and the words it came
 * from light up in the transcript; hover an underlined quote and its sticky
 * lights up on the board. Click to jump to the other side.
 *
 * It also tracks "follow": while nobody is panning or zooming the board by
 * hand, the camera glides to whatever Claude just changed.
 */
type Focus = { segmentIds: string[]; noteId?: string } | null

/** Something on the board: note ids, diagram node ids, a cluster id… and/or a region. */
export type BoardTarget = { refs?: string[]; target?: ActivityTarget }

/** What the whiteboard exposes to the rest of the page (registered on mount). */
export type BoardApi = {
  reveal: (t: BoardTarget) => void
  /** where a sticky is on screen right now (for the flying quote) */
  rectOf: (noteId: string) => DOMRect | null
}

type Ctx = {
  focus: Focus
  setFocus: (f: Focus) => void
  /** scroll the transcript to a segment and flash it */
  revealSegment: (segmentId: string) => void
  /** fly the board camera to something and flash it */
  revealOnBoard: (t: BoardTarget) => void
  boardApi: React.RefObject<BoardApi | null>
  /** call on manual panning/zooming; pauses follow for a while */
  touchBoard: () => void
  following: () => boolean
  resumeFollow: () => void
}

const FocusContext = createContext<Ctx | null>(null)

const FOLLOW_PAUSE_MS = 12_000

export function flash(el: Element | null) {
  if (!(el instanceof HTMLElement) || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  el.animate(
    [
      { backgroundColor: 'var(--claude-soft)' },
      { backgroundColor: 'var(--claude-soft)', offset: 0.35 },
      { backgroundColor: 'transparent' },
    ],
    { duration: 1400, easing: 'cubic-bezier(.2,.7,.2,1)' },
  )
}

type ProviderProps = { children: React.ReactNode; showBoard: () => void; showTranscript: () => void }

export function FocusProvider({ children, showBoard, showTranscript }: ProviderProps): React.JSX.Element {
  const [focus, setFocus] = useState<Focus>(null)
  const lastTouch = useRef(0)
  const boardApi = useRef<BoardApi | null>(null)

  const revealSegment: Ctx['revealSegment'] = useCallback(
    (segmentId: string): void => {
      showTranscript()
      requestAnimationFrame((): void => {
        const el: Element | null = document.querySelector(`[data-seg="${segmentId}"]`)
        el?.scrollIntoView({ block: 'center', behavior: 'smooth' })
        flash(el)
      })
    },
    [showTranscript],
  )

  const value = useMemo<Ctx>(
    () => ({
      focus,
      setFocus,
      revealSegment,
      revealOnBoard: (target: BoardTarget): void => {
        showBoard()
        boardApi.current?.reveal(target)
      },
      boardApi,
      touchBoard: () => {
        lastTouch.current = Date.now()
      },
      following: () => Date.now() - lastTouch.current > FOLLOW_PAUSE_MS,
      resumeFollow: () => {
        lastTouch.current = 0
      },
    }),
    [focus, revealSegment, showBoard],
  )
  return <FocusContext.Provider value={value}>{children}</FocusContext.Provider>
}

export function useFocus() {
  const ctx = useContext(FocusContext)
  if (!ctx) throw new Error('useFocus outside FocusProvider')
  return ctx
}
