'use client'

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, CircleCheck, CircleHelp, Hash, ListTodo, Sparkles } from 'lucide-react'
import type { Activity, Note, Room, TranscriptSegment } from '@openroom/shared'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { askClaude } from '@/lib/use-room'
import { clock, initials, NOTE_LABEL } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useFocus } from './focus'

export const NOTE_ICON = { decision: CircleCheck, action: ListTodo, question: CircleHelp, number: Hash } as const

type Entry =
  | { kind: 'turn'; id: string; speaker: string; startMs: number; segments: TranscriptSegment[] }
  | { kind: 'activity'; id: string; items: Activity[] }

/** Segments grouped into speaker turns, with Claude's activity slotted in where it happened. */
function buildEntries(segments: TranscriptSegment[], activity: Activity[]): Entry[] {
  const entries: Entry[] = []
  let a = 0
  const pushActivity = (until: number) => {
    const items: Activity[] = []
    while (a < activity.length && activity[a].atMs <= until) items.push(activity[a++])
    if (items.length) entries.push({ kind: 'activity', id: `act-${items[0].id}`, items })
  }
  for (const s of segments) {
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
  const entries = useMemo(() => buildEntries(room.segments, room.activity), [room.segments, room.activity])
  const notesBySegment = useMemo(() => {
    const map = new Map<string, Note[]>()
    for (const n of room.notes) map.set(n.segmentId, [...(map.get(n.segmentId) ?? []), n])
    return map
  }, [room.notes])

  // stick to the bottom while live; stop when the reader scrolls up
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && live) el.scrollTop = el.scrollHeight
  }, [entries, room.notes, live])

  const onScroll = () => {
    const el = scroller.current
    if (!el) return
    setLive(el.scrollHeight - el.scrollTop - el.clientHeight < 48)
  }

  return (
    <aside className="relative flex min-h-0 flex-col border-r bg-plane">
      <div className="flex h-12 shrink-0 items-center justify-between px-5">
        <span className="eyebrow">Transcript</span>
        <span className="eyebrow tabular text-ink-3">{room.segments.filter(s => s.final).length} lines</span>
      </div>

      <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto px-5 pb-4 [mask-image:linear-gradient(to_bottom,transparent,black_28px)]">
        {entries.length === 0 && (
          <p className="pt-2 text-[15px] text-ink-2">Waiting for someone to speak…</p>
        )}
        {entries.map(e =>
          e.kind === 'turn' ? (
            <Turn key={e.id} turn={e} notesBySegment={notesBySegment} />
          ) : (
            <ActivityGroup key={e.id} items={e.items} />
          ),
        )}
      </div>

      {!live && (
        <Button
          variant="secondary"
          size="sm"
          className="absolute bottom-[176px] left-1/2 -translate-x-1/2 border bg-surface"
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
    <div className="animate-rise pt-4">
      <div className="flex items-center gap-2.5">
        <Avatar size="sm">
          <AvatarFallback className="bg-surface-2 text-[13px] font-medium text-ink">{initials(turn.speaker)}</AvatarFallback>
        </Avatar>
        <span className="text-[15px] font-semibold">{turn.speaker}</span>
        <span className="eyebrow tabular text-ink-3">{clock(turn.startMs)}</span>
      </div>
      <div className="mt-1 space-y-1 pl-[34px]">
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
    <div data-seg={segment.id} className={cn('-mx-1.5 rounded-md px-1.5 py-0.5 transition-colors duration-200', lit && 'bg-brand-soft')}>
      <p className={cn('text-[16px] leading-[1.55]', segment.final ? 'text-ink' : 'caret text-ink-2')}>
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
                className="animate-rise cursor-pointer gap-1.5 border-line-2 bg-surface text-ink-2 hover:text-ink"
              >
                <button
                  onMouseEnter={() => setFocus({ segmentIds: [segment.id], noteId: n.id })}
                  onMouseLeave={() => setFocus(null)}
                  onClick={() => revealOnBoard(`[data-note="${n.id}"]`)}
                >
                  <Icon className="text-primary" />
                  {n.kind === 'number' ? n.value : NOTE_LABEL[n.kind]}
                  {n.owner && <span className="text-ink-3">· {n.owner}</span>}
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
        onClick={() => revealOnBoard(`[data-note="${note.id}"]`)}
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
    <div className="animate-rise mt-4 ml-[34px] rounded-lg border bg-surface px-3 py-2.5">
      <div className="flex items-center gap-2 text-[14px]">
        <Sparkles className="size-4 text-brand" />
        <span className="font-semibold">Claude</span>
        <span className="text-ink-2">updated the board</span>
      </div>
      <ul className="mt-1.5 space-y-1 pl-6">
        {shown.map(a => (
          <li key={a.id} className="animate-rise">
            <button
              className="text-left text-[14px] leading-snug text-ink-2 hover:text-ink"
              onClick={() => revealOnBoard(`[data-block="${a.target === 'notes' ? 'questions' : a.target}"]`)}
            >
              {a.text}
            </button>
          </li>
        ))}
      </ul>
      {items.length > 2 && (
        <Button variant="ghost" size="xs" className="mt-1 ml-5 text-ink-2" onClick={() => setOpen(o => !o)}>
          {open ? 'Show less' : `+${items.length - 2} more`}
        </Button>
      )}
    </div>
  )
}

const QUICK_ASKS = ['Draw this as a diagram', 'Compare the options', 'Put the dates on a timeline']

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
    <div className="shrink-0 border-t bg-plane p-4">
      <form
        className="rounded-2xl border border-input bg-surface transition-colors focus-within:border-ring"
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
          placeholder={disabled ? 'The meeting has ended' : 'Ask Claude to add something to the board'}
          className="min-h-0 resize-none border-0 bg-transparent px-3.5 pt-3 text-[15px] shadow-none focus-visible:ring-0 dark:bg-transparent"
        />
        <div className="flex items-center justify-between px-3 pb-2.5">
          <span className="eyebrow text-ink-3">
            {state === 'sent'
              ? scripted
                ? 'Replay: Claude is scripted'
                : 'Sent to Claude'
              : state === 'error'
                ? 'Could not send'
                : '↵ to send'}
          </span>
          <Button type="submit" size="icon-sm" disabled={disabled || !text.trim() || state === 'sending'} aria-label="Send">
            <ArrowUp />
          </Button>
        </div>
      </form>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {QUICK_ASKS.map(q => (
          <Button
            key={q}
            variant="ghost"
            size="sm"
            disabled={disabled}
            className="h-7 bg-fill px-2.5 text-[13px] text-ink-2 hover:bg-fill-2 hover:text-ink"
            onClick={() => void send(q)}
          >
            {q}
          </Button>
        ))}
      </div>
    </div>
  )
}
