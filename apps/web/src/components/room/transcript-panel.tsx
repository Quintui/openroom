'use client'

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  CircleCheck,
  CircleHelp,
  Globe,
  Hash,
  Lightbulb,
  ListTodo,
  MessageCircle,
  Search,
  TriangleAlert,
} from 'lucide-react'
import type { Activity, HelperState, Note, Room, Suggestion, TranscriptSegment } from '@openroom/shared'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { askClaude } from '@/lib/use-room'
import { clock, initials, NOTE_LABEL } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useFocus } from './focus'

export const NOTE_ICON = { idea: Lightbulb, decision: CircleCheck, action: ListTodo, question: CircleHelp, number: Hash } as const

type Entry =
  | { kind: 'turn'; id: string; speaker: string; startMs: number; segments: TranscriptSegment[] }
  | { kind: 'activity'; id: string; items: Activity[] }
  | { kind: 'suggestion'; id: string; suggestion: Suggestion }

type ClaudeEvent = { t: 'activity'; atMs: number; activity: Activity } | { t: 'suggestion'; atMs: number; suggestion: Suggestion }

/**
 * Segments grouped into speaker turns, with Claude slotted in where it
 * happened: board updates (grouped per run) and what it said as a teammate.
 */
function buildEntries(segments: TranscriptSegment[], activity: Activity[], suggestions: Suggestion[]): Entry[] {
  const entries: Entry[] = []
  const events: ClaudeEvent[] = [
    ...activity.map(a => ({ t: 'activity' as const, atMs: a.atMs, activity: a })),
    ...suggestions.map(s => ({ t: 'suggestion' as const, atMs: s.atMs, suggestion: s })),
  ].sort((x, y) => x.atMs - y.atMs)
  let a = 0
  const pushActivity = (until: number) => {
    let items: Activity[] = []
    const flush = () => {
      if (items.length) entries.push({ kind: 'activity', id: `act-${items[0].id}`, items })
      items = []
    }
    while (a < events.length && events[a].atMs <= until) {
      const e = events[a++]
      if (e.t === 'activity') items.push(e.activity)
      else {
        flush()
        entries.push({ kind: 'suggestion', id: `sug-${e.suggestion.id}`, suggestion: e.suggestion })
      }
    }
    flush()
  }
  for (const s of segments) {
    if (!s.final && !s.text) continue // a live draft that was replaced
    pushActivity(s.startMs)
    const last = entries.at(-1)
    if (last?.kind === 'turn' && last.speaker === s.speaker) last.segments.push(s)
    else entries.push({ kind: 'turn', id: s.id, speaker: s.speaker, startMs: s.startMs, segments: [s] })
  }
  pushActivity(Infinity)
  return entries
}

export function TranscriptPanel({ room }: { room: Room }) {
  const scroller = useRef<HTMLDivElement>(null)
  const [live, setLive] = useState(true)
  const entries = useMemo(
    () => buildEntries(room.segments, room.activity, room.suggestions ?? []),
    [room.segments, room.activity, room.suggestions],
  )
  const notesBySegment = useMemo(() => {
    const map = new Map<string, Note[]>()
    for (const n of room.notes) map.set(n.segmentId, [...(map.get(n.segmentId) ?? []), n])
    return map
  }, [room.notes])

  // stick to the bottom while live; stop when the reader scrolls up
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && live) el.scrollTop = el.scrollHeight
  }, [entries, room.notes, room.helper, live])

  const onScroll = () => {
    const el = scroller.current
    if (!el) return
    setLive(el.scrollHeight - el.scrollTop - el.clientHeight < 48)
  }

  return (
    <aside className="relative flex min-h-0 flex-col border-r bg-sidebar">
      <div className="flex h-11 shrink-0 items-center justify-between px-4">
        <span className="text-sm font-medium">Transcript</span>
        <span className="tabular text-xs text-muted-foreground">{room.segments.filter(s => s.final).length} lines</span>
      </div>

      <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 [mask-image:linear-gradient(to_bottom,transparent,black_24px)]">
        {entries.length === 0 && (
          <p className="pt-2 text-sm text-muted-foreground">Waiting for someone to speak…</p>
        )}
        {entries.map(e =>
          e.kind === 'turn' ? (
            <Turn key={e.id} turn={e} notesBySegment={notesBySegment} />
          ) : e.kind === 'suggestion' ? (
            <SuggestionCard key={e.id} suggestion={e.suggestion} />
          ) : (
            <ActivityGroup key={e.id} items={e.items} />
          ),
        )}
        <HelperLine state={room.helper ?? 'idle'} />
      </div>

      {!live && (
        <Button
          variant="outline"
          size="sm"
          className="absolute bottom-[168px] left-1/2 -translate-x-1/2 rounded-full shadow-sm"
          onClick={() => setLive(true)}
        >
          <ArrowDown /> Jump to live
        </Button>
      )}

      <AskBox roomId={room.id} disabled={room.status === 'ended'} scripted={room.agent === 'scripted'} />
    </aside>
  )
}

function Turn({ turn, notesBySegment }: { turn: Extract<Entry, { kind: 'turn' }>; notesBySegment: Map<string, Note[]> }) {
  return (
    <div className="animate-rise pt-5">
      <div className="flex items-center gap-2">
        <Avatar size="sm">
          <AvatarFallback className="bg-background text-[11px] font-medium ring-1 ring-border">{initials(turn.speaker)}</AvatarFallback>
        </Avatar>
        <span className="text-sm font-medium">{turn.speaker}</span>
        <span className="tabular font-mono text-[11px] text-muted-foreground">{clock(turn.startMs)}</span>
      </div>
      <div className="mt-1 space-y-0.5 pl-8">
        {turn.segments.map(s => (
          <Segment key={s.id} segment={s} notes={notesBySegment.get(s.id) ?? []} />
        ))}
      </div>
    </div>
  )
}

function Segment({ segment, notes }: { segment: TranscriptSegment; notes: Note[] }) {
  const { focus, setFocus, revealOnBoard } = useFocus()
  const lit = !!focus?.segmentIds.includes(segment.id)

  return (
    <div data-seg={segment.id} className={cn('-mx-1.5 rounded-md px-1.5 py-0.5 transition-colors duration-200', lit && 'bg-claude-soft')}>
      <p className={cn('text-[14.5px] leading-6', segment.final ? 'text-foreground/90' : 'caret text-muted-foreground')}>
        <QuotedText text={segment.text} notes={segment.final ? notes : []} />
      </p>
      {segment.final && notes.length > 0 && (
        <div className="mt-1.5 mb-1 flex flex-wrap gap-1.5">
          {notes.map(n => {
            const Icon = NOTE_ICON[n.kind]
            return (
              <Badge
                key={n.id}
                asChild
                variant="outline"
                className="animate-rise cursor-pointer gap-1 rounded-full bg-background font-normal text-muted-foreground transition-colors hover:border-claude/40 hover:text-foreground"
              >
                <button
                  onMouseEnter={() => setFocus({ segmentIds: [segment.id], noteId: n.id })}
                  onMouseLeave={() => setFocus(null)}
                  onClick={() => revealOnBoard({ refs: [n.id] })}
                >
                  <Icon className="text-claude" />
                  {n.kind === 'number' ? n.value : NOTE_LABEL[n.kind]}
                  {n.owner && <span className="opacity-70">· {n.owner}</span>}
                </button>
              </Badge>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** The segment text with each note's quote underlined (one blue stroke). */
function QuotedText({ text, notes }: { text: string; notes: Note[] }) {
  const { setFocus, revealOnBoard } = useFocus()
  const spans = notes
    .map(n => ({ note: n, at: text.indexOf(n.quote) }))
    .filter(s => s.at >= 0 && s.note.quote.length < text.length)
    .sort((a, b) => a.at - b.at)
  const parts: React.ReactNode[] = []
  let cursor = 0
  for (const { note, at } of spans) {
    if (at < cursor) continue // overlapping quotes: keep the first
    parts.push(text.slice(cursor, at))
    parts.push(
      <mark
        key={note.id}
        data-quote-note={note.id}
        className="quote-mark cursor-pointer bg-transparent text-inherit"
        onMouseEnter={() => setFocus({ segmentIds: [note.segmentId], noteId: note.id })}
        onMouseLeave={() => setFocus(null)}
        onClick={() => revealOnBoard({ refs: [note.id] })}
      >
        {note.quote}
      </mark>,
    )
    cursor = at + note.quote.length
  }
  parts.push(text.slice(cursor))
  // a note whose quote is the whole segment: underline all of it
  if (notes.some(n => n.quote === text)) {
    const n = notes.find(x => x.quote === text)!
    return (
      <mark data-quote-note={n.id} className="quote-mark bg-transparent text-inherit">
        {text}
      </mark>
    )
  }
  return <>{parts.map((p, i) => <Fragment key={i}>{p}</Fragment>)}</>
}

/** One slow-loop run: "Claude · Added Payment queue to the diagram · +6 more". */
function ActivityGroup({ items }: { items: Activity[] }) {
  const [open, setOpen] = useState(false)
  const { revealOnBoard } = useFocus()
  const shown = open ? items : items.slice(0, 2)
  return (
    <div className="animate-rise mt-4 rounded-lg border bg-background px-3 py-2.5 shadow-xs">
      <div className="flex items-center gap-2 text-sm">
        <ClaudeMark />
        <span className="font-medium">Claude</span>
        <span className="text-muted-foreground">updated the board</span>
      </div>
      <ul className="mt-1.5 space-y-1 pl-7">
        {shown.map(a => (
          <li key={a.id} className="animate-rise">
            <button
              className="text-left text-[13px] leading-snug text-muted-foreground transition-colors hover:text-foreground"
              onClick={() => revealOnBoard({ target: a.target, refs: a.refs })}
            >
              {a.text}
            </button>
          </li>
        ))}
      </ul>
      {items.length > 2 && (
        <Button variant="ghost" size="xs" className="mt-1 ml-5 text-muted-foreground" onClick={() => setOpen(o => !o)}>
          {open ? 'Show less' : `+${items.length - 2} more`}
        </Button>
      )}
    </div>
  )
}

const SUGGESTION = {
  idea: { icon: Lightbulb, label: 'has an idea' },
  risk: { icon: TriangleAlert, label: 'flags a risk' },
  fact: { icon: Search, label: 'looked it up' },
  answer: { icon: MessageCircle, label: 'answered' },
} as const

/** Claude chiming in as a teammate: a suggestion, a risk, a looked-up fact or an answer. */
function SuggestionCard({ suggestion: s }: { suggestion: Suggestion }) {
  const { setFocus } = useFocus()
  const { icon: Icon, label } = SUGGESTION[s.kind]
  return (
    <div
      className="animate-rise mt-4 rounded-lg border border-claude/25 bg-background px-3 py-2.5 shadow-xs"
      onMouseEnter={() => s.segmentIds.length && setFocus({ segmentIds: s.segmentIds })}
      onMouseLeave={() => setFocus(null)}
    >
      <div className="flex items-center gap-2 text-sm">
        <ClaudeMark />
        <span className="font-medium">Claude</span>
        <span className="flex min-w-0 items-center gap-1 text-muted-foreground">
          <Icon className="size-3.5 shrink-0 text-claude" />
          <span className="truncate">{s.kind === 'answer' && s.askedBy ? `answered ${s.askedBy}` : label}</span>
        </span>
        <span className="tabular ml-auto font-mono text-[11px] text-muted-foreground">{clock(s.atMs)}</span>
      </div>
      <div className="mt-1.5 pl-7">
        {s.asked && <p className="mb-1 line-clamp-2 text-[13px] text-muted-foreground">“{s.asked}”</p>}
        <p className="text-[14px] leading-snug font-medium">{s.title}</p>
        <p className="mt-0.5 text-[13.5px] leading-snug text-foreground/80">{s.text}</p>
        {s.sources.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {s.sources.map(src => (
              <Badge key={src.url} asChild variant="outline" className="max-w-full gap-1 rounded-full font-normal text-muted-foreground hover:text-foreground">
                <a href={src.url} target="_blank" rel="noreferrer" title={src.title || src.url}>
                  <Globe />
                  <span className="truncate">{hostOf(src.url)}</span>
                </a>
              </Badge>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** What the teammate is doing right now, at the end of the transcript. */
function HelperLine({ state }: { state: HelperState }) {
  if (state === 'idle') return null
  return (
    <div className="animate-rise mt-4 flex items-center gap-2 text-sm text-muted-foreground">
      <ClaudeMark className="animate-pulse" />
      {state === 'searching' ? 'Claude is searching the web…' : 'Claude is thinking…'}
    </div>
  )
}

const QUICK_ASKS = ['What are we missing?', 'Sort the stickies', 'Draw this as a diagram']

function AskBox({ roomId, disabled, scripted }: { roomId: string; disabled: boolean; scripted: boolean }) {
  const [text, setText] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')

  useEffect(() => {
    if (state !== 'sent' && state !== 'error') return
    const t = setTimeout(() => setState('idle'), 2500)
    return () => clearTimeout(t)
  }, [state])

  async function send(value: string) {
    const ask = value.trim()
    if (!ask || state === 'sending') return
    setState('sending')
    try {
      await askClaude(roomId, ask)
      setText('')
      setState('sent')
    } catch {
      setState('error')
    }
  }

  return (
    <div className="shrink-0 p-3 pt-2">
      <div className="mb-2 flex flex-wrap gap-1.5">
        {QUICK_ASKS.map(q => (
          <Button
            key={q}
            variant="outline"
            size="xs"
            disabled={disabled}
            className="rounded-full px-2.5 font-normal text-muted-foreground"
            onClick={() => void send(q)}
          >
            {q}
          </Button>
        ))}
      </div>
      <form
        className="rounded-xl border bg-background shadow-xs transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/20"
        onSubmit={e => {
          e.preventDefault()
          void send(text)
        }}
      >
        <Textarea
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void send(text)
            }
          }}
          disabled={disabled}
          rows={2}
          placeholder={disabled ? 'The meeting has ended' : 'Ask Claude anything, or to change the board'}
          className="min-h-0 resize-none border-0 bg-transparent px-3 pt-2.5 text-sm shadow-none focus-visible:ring-0 dark:bg-transparent"
        />
        <div className="flex items-center justify-between pr-2 pb-2 pl-3">
          <span className="text-xs text-muted-foreground">
            {state === 'sent'
              ? scripted
                ? 'Replay: Claude is scripted'
                : 'Sent to Claude'
              : state === 'error'
                ? 'Could not send'
                : 'Enter to send'}
          </span>
          <Button type="submit" size="icon-sm" disabled={disabled || !text.trim() || state === 'sending'} aria-label="Send">
            <ArrowUp />
          </Button>
        </div>
      </form>
    </div>
  )
}

/** Claude's small mark: its colour with a spark. */
export function ClaudeMark({ className }: { className?: string }) {
  return (
    <span className={cn('flex size-5 shrink-0 items-center justify-center rounded-full bg-claude text-white', className)}>
      <svg viewBox="0 0 16 16" className="size-3" aria-hidden>
        <path d="M8 1.5v13M1.5 8h13M3.4 3.4l9.2 9.2M12.6 3.4l-9.2 9.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    </span>
  )
}
