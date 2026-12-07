'use client'

import dynamic from 'next/dynamic'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { RailItem, RailKind, Room, TranscriptSegment } from '@openroom/shared'
import {
  Avatar,
  Backdrop,
  Composer,
  Dropdown,
  Highlight,
  IconButton,
  Spacer,
  Status,
  Toolbar,
} from './bright'
import { askClaude, useRoom } from '@/lib/use-room'

const BoardCanvas = dynamic(() => import('./board-canvas'), { ssr: false })

const RAIL: { kind: RailKind; label: string }[] = [
  { kind: 'decision', label: 'Decisions' },
  { kind: 'action', label: 'Action items' },
  { kind: 'highlight', label: 'Key points' },
  { kind: 'question', label: 'Open questions' },
]

const statusText: Record<Room['status'], string> = {
  joining: 'Joining the call',
  listening: 'Listening',
  thinking: 'Thinking',
  drawing: 'Drawing',
  ended: 'Meeting ended',
}

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map(p => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

export function BoardRoom({ roomId }: { roomId: string }) {
  const room = useRoom(roomId)
  const [focus, setFocus] = useState<string[]>([])
  const [expanded, setExpanded] = useState(false)
  const [ask, setAsk] = useState('')

  useFlyingQuotes(room?.rail)

  if (!room) {
    return (
      <div className="b-root b-app or-loading">
        <span className="b-eyebrow">Connecting to room {roomId}</span>
      </div>
    )
  }

  const live = room.status === 'thinking' || room.status === 'drawing'

  return (
    <div className="b-root b-app">
      <main className="b-main or-main">
        <Backdrop field="garden" mode="halftone" anchor="bottom-left" size={0.55} strength={0.35} />
        <Toolbar>
          <Dropdown icon="doc" value={room.board.title} />
          <div className="or-people">
            {room.participants.map(p => (
              <span key={p} title={p}>
                <Avatar initials={initials(p)} />
              </span>
            ))}
          </div>
          <Spacer />
          <Status state={room.status === 'ended' ? 'done' : live ? 'running' : 'idle'}>
            {statusText[room.status]}
          </Status>
          <IconButton
            icon="globe"
            title="Copy board link"
            onClick={() => navigator.clipboard.writeText(location.href)}
          />
        </Toolbar>

        <div className="or-body">
          <BoardCanvas board={room.board} onSelectNode={ids => setFocus(ids)} />

          <aside className="or-rail">
            <div className="or-rail-scroll">
              {RAIL.map(({ kind, label }) => {
                const items = room.rail.filter(r => r.kind === kind)
                if (!items.length) return null
                return (
                  <section key={kind} className="or-rail-section">
                    <div className="b-eyebrow">{label}</div>
                    {items.map(item => (
                      <RailRow
                        key={item.id}
                        item={item}
                        segment={room.segments.find(s => s.id === item.segmentId)}
                        onClick={() => {
                          setFocus([item.segmentId])
                          setExpanded(true)
                        }}
                      />
                    ))}
                  </section>
                )
              })}
              {room.rail.length === 0 && (
                <p className="or-empty">Decisions, action items and key points show up here as people talk.</p>
              )}
            </div>
            <Composer
              value={ask}
              onChange={setAsk}
              placeholder="Ask Claude to draw something"
              onSend={() => {
                void askClaude(room.id, ask)
                setAsk('')
              }}
            />
          </aside>
        </div>

        <TranscriptStrip
          segments={room.segments}
          rail={room.rail}
          focus={focus}
          expanded={expanded}
          onToggle={() => setExpanded(e => !e)}
        />
      </main>
    </div>
  )
}

function RailRow({ item, segment, onClick }: { item: RailItem; segment?: TranscriptSegment; onClick: () => void }) {
  return (
    <button className="or-rail-row b-enter" data-rail={item.id} onClick={onClick}>
      <span className="or-rail-text">{item.text}</span>
      <span className="or-rail-meta">
        {item.owner ? `${item.owner} · ` : ''}
        {segment ? `${segment.speaker} at ${clock(segment.startMs)}` : ''}
      </span>
    </button>
  )
}

function TranscriptStrip({
  segments,
  rail,
  focus,
  expanded,
  onToggle,
}: {
  segments: TranscriptSegment[]
  rail: RailItem[]
  focus: string[]
  expanded: boolean
  onToggle: () => void
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const quotes = useMemo(() => {
    const m = new Map<string, string>()
    for (const r of rail) m.set(r.segmentId, r.quote)
    return m
  }, [rail])
  const shown = expanded ? segments : segments.slice(-3)

  // follow the conversation, or jump to the focused sentence
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const target = focus.length ? el.querySelector(`[data-seg="${focus[0]}"]`) : null
    if (target) target.scrollIntoView({ block: 'center', behavior: 'smooth' })
    else el.scrollTop = el.scrollHeight
  }, [shown.length, focus, expanded])

  return (
    <section className="or-strip" data-expanded={expanded}>
      <div className="or-strip-head">
        <span className="b-eyebrow">Live transcript</span>
        <Spacer />
        <Dropdown value={expanded ? 'Collapse' : 'Full transcript'} onClick={onToggle} />
      </div>
      <div className="or-strip-scroll" ref={scrollRef}>
        {shown.map(s => (
          <p
            key={s.id}
            className="or-line b-enter"
            data-seg={s.id}
            data-final={s.final}
            data-focus={focus.includes(s.id)}
          >
            <span className="or-speaker">{s.speaker}</span>
            <LineText text={s.text} quote={quotes.get(s.id)} />
          </p>
        ))}
        {segments.length === 0 && <p className="or-empty">Waiting for someone to talk…</p>}
      </div>
    </section>
  )
}

function LineText({ text, quote }: { text: string; quote?: string }) {
  const at = quote ? text.indexOf(quote) : -1
  if (!quote || at === -1) return <span>{text}</span>
  return (
    <span>
      {text.slice(0, at)}
      <span className="or-quote" data-quote>
        <Highlight>{quote}</Highlight>
      </span>
      {text.slice(at + quote.length)}
    </span>
  )
}

/**
 * The signature animation: when Claude picks out a sentence, the exact words lift
 * off the transcript and fly into their row on the rail.
 */
function useFlyingQuotes(rail: RailItem[] | undefined) {
  const seen = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (!rail) return
    if (!seen.current) {
      // don't animate what was already there when the page opened
      seen.current = new Set(rail.map(r => r.id))
      return
    }
    for (const item of rail) {
      if (seen.current.has(item.id)) continue
      seen.current.add(item.id)
      requestAnimationFrame(() => fly(item))
    }
  }, [rail])
}

function fly(item: RailItem) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const from = document.querySelector(`[data-seg="${item.segmentId}"] [data-quote]`)
  const to = document.querySelector(`[data-rail="${item.id}"]`)
  if (!from || !to) return
  const a = from.getBoundingClientRect()
  const b = to.getBoundingClientRect()
  const ghost = document.createElement('div')
  ghost.className = 'or-ghost'
  ghost.textContent = item.quote
  Object.assign(ghost.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px` })
  document.body.appendChild(ghost)
  ghost
    .animate(
      [
        { transform: 'translate(0, 0)', opacity: 1 },
        { transform: `translate(${b.left - a.left}px, ${b.top - a.top}px)`, opacity: 0 },
      ],
      { duration: 700, easing: 'cubic-bezier(.2,.7,.2,1)' },
    )
    .finished.finally(() => ghost.remove())
}
