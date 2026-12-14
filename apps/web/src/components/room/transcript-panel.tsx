'use client'

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  AudioLines,
  ChevronDown,
  Workflow,
  type LucideIcon,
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
import { Speaker } from '@/components/people'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupTextarea } from '@/components/ui/input-group'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from '@/components/ui/empty'
import { askClaude } from '@/lib/use-room'
import { clock, NOTE_LABEL } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useFocus } from './focus'

const NOTE_ICON: Record<Note['kind'], LucideIcon> = {
  idea: Lightbulb,
  decision: CircleCheck,
  action: ListTodo,
  question: CircleHelp,
  number: Hash,
} as const

type Entry =
  | { kind: 'turn'; id: string; speaker: string; startMs: number; segments: TranscriptSegment[] }
  | { kind: 'activity'; id: string; items: Activity[] }
  | { kind: 'suggestion'; id: string; suggestion: Suggestion }

type ClaudeEvent =
  { t: 'activity'; atMs: number; activity: Activity } | { t: 'suggestion'; atMs: number; suggestion: Suggestion }

/**
 * Segments grouped into speaker turns, with Claude slotted in where it
 * happened: board updates (grouped per run) and what it said as a teammate.
 */
function buildEntries(segments: TranscriptSegment[], activity: Activity[], suggestions: Suggestion[]): Entry[] {
  const entries: Entry[] = []
  const events: ClaudeEvent[] = [
    ...activity.map((a: Activity): ClaudeEvent => ({ t: 'activity' as const, atMs: a.atMs, activity: a })),
    ...suggestions.map((s: Suggestion): ClaudeEvent => ({ t: 'suggestion' as const, atMs: s.atMs, suggestion: s })),
  ].sort((x: ClaudeEvent, y: ClaudeEvent): number => x.atMs - y.atMs)
  let a: number = 0
  function pushActivity(until: number): void {
    let items: Activity[] = []
    function flush(): void {
      if (items.length) entries.push({ kind: 'activity', id: `act-${items[0].id}`, items })
      items = []
    }
    while (a < events.length && events[a].atMs <= until) {
      const e: ClaudeEvent = events[a++]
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
    const last: Entry | undefined = entries.at(-1)
    if (last?.kind === 'turn' && last.speaker === s.speaker) last.segments.push(s)
    else entries.push({ kind: 'turn', id: s.id, speaker: s.speaker, startMs: s.startMs, segments: [s] })
  }
  pushActivity(Infinity)
  return entries
}

type PanelProps = { room: Room; visible: boolean; feed: string; setFeed: (value: string) => void }

export function TranscriptPanel({ room, visible, feed, setFeed }: PanelProps): React.JSX.Element {
  const scroller: React.RefObject<HTMLDivElement | null> = useRef<HTMLDivElement>(null)
  const [live, setLive]: [boolean, (value: boolean) => void] = useState(true)
  const entries: Entry[] = useMemo(
    (): Entry[] => buildEntries(room.segments, room.activity, room.suggestions ?? []),
    [room.segments, room.activity, room.suggestions],
  )
  const notesBySegment: Map<string, Note[]> = useMemo((): Map<string, Note[]> => {
    const map: Map<string, Note[]> = new Map()
    room.notes.forEach((note: Note): void => {
      map.set(note.segmentId, [...(map.get(note.segmentId) ?? []), note])
    })
    return map
  }, [room.notes])
  const ended: boolean = room.status === 'ended'

  useLayoutEffect((): void => {
    const el: HTMLDivElement | null = scroller.current
    if (visible && feed === 'transcript' && el && live) el.scrollTop = el.scrollHeight
  }, [entries, room.notes, room.helper, live, visible, ended, feed])

  function onScroll(): void {
    const el: HTMLDivElement | null = scroller.current
    if (el && visible && feed === 'transcript') setLive(el.scrollHeight - el.scrollTop - el.clientHeight < 48)
  }

  return (
    <aside aria-label="Meeting transcript" className="flex min-h-0 min-w-0 flex-1 flex-col border-l bg-sidebar">
      <Tabs value={feed} onValueChange={setFeed} className="min-h-0 flex-1 gap-0">
        <div className="flex h-14 shrink-0 items-center justify-between border-b px-4">
          <TabsList variant="line" aria-label="Conversation">
            <TabsTrigger value="transcript">
              <AudioLines />
              Transcript
            </TabsTrigger>
            <TabsTrigger value="claude">
              <ClaudeMark />
              Claude{room.suggestions?.length > 0 && <Badge variant="secondary">{room.suggestions.length}</Badge>}
            </TabsTrigger>
          </TabsList>
          <span className="tabular text-xs text-muted-foreground max-sm:hidden" hidden={feed !== 'transcript'}>
            {room.segments.filter((s: TranscriptSegment): boolean => s.final).length} lines
          </span>
        </div>
        <TabsContent value="transcript" forceMount className="relative">
          <div
            ref={scroller}
            onScroll={onScroll}
            className={cn(
              'h-full overflow-y-auto overscroll-contain px-5 pb-5 wrap-anywhere',
              live && 'mask-t-from-[calc(100%-24px)]',
            )}
          >
            {!entries.length && (
              <p className="py-6 text-sm text-muted-foreground">
                {ended ? 'No speech recorded.' : 'Waiting for someone to speak…'}
              </p>
            )}
            {entries.map((e: Entry): React.JSX.Element =>
              e.kind === 'turn' ? (
                <Turn key={e.id} turn={e} notesBySegment={notesBySegment} />
              ) : e.kind === 'suggestion' ? (
                <SuggestionCard key={e.id} suggestion={e.suggestion} />
              ) : (
                <ActivityGroup key={e.id} items={e.items} />
              ),
            )}
          </div>
          {!live && (
            <Button
              variant="outline"
              size="sm"
              className="absolute bottom-3 left-1/2 -translate-x-1/2 shadow-md"
              onClick={(): void => setLive(true)}
            >
              <ArrowDown /> {ended ? 'Jump to end' : 'Jump to live'}
            </Button>
          )}
        </TabsContent>
        <ClaudeFeed room={room} />
      </Tabs>
      <HelperLine state={room.helper ?? 'idle'} />
      {!ended && <AskBox roomId={room.id} scripted={room.agent === 'scripted'} />}
    </aside>
  )
}

function ClaudeFeed({ room }: { room: Room }): React.JSX.Element {
  return (
    <TabsContent value="claude" className="overflow-y-auto overscroll-contain px-5 pb-5 wrap-anywhere">
      {room.suggestions?.length ? (
        room.suggestions
          .slice()
          .reverse()
          .map((s: Suggestion): React.JSX.Element => <SuggestionCard key={s.id} suggestion={s} />)
      ) : (
        <Empty className="mt-10">
          <EmptyHeader>
            <ClaudeMark />
            <EmptyTitle>{room.agent === 'scripted' ? 'Scripted replay' : 'No suggestions yet'}</EmptyTitle>
            <EmptyDescription>
              {room.agent === 'scripted'
                ? 'This demo replays recorded board edits. In a live call, Claude’s answers and sources appear here.'
                : 'Claude’s ideas, answers and sources from this meeting appear here.'}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </TabsContent>
  )
}

function Turn({
  turn,
  notesBySegment,
}: {
  turn: Extract<Entry, { kind: 'turn' }>
  notesBySegment: Map<string, Note[]>
}): React.JSX.Element {
  return (
    <div className="animate-rise pt-5">
      <div className="flex items-center gap-2">
        <Speaker name={turn.speaker} />
        <span className="min-w-0 truncate text-sm font-semibold">{turn.speaker}</span>
        <span className="tabular ml-auto font-mono text-xs text-muted-foreground">{clock(turn.startMs)}</span>
      </div>
      <div className="mt-1 flex flex-col gap-0.5 pl-8">
        {turn.segments.map((s: TranscriptSegment): React.JSX.Element => (
          <Segment key={s.id} segment={s} notes={notesBySegment.get(s.id) ?? []} />
        ))}
      </div>
    </div>
  )
}

function Segment({ segment, notes }: { segment: TranscriptSegment; notes: Note[] }): React.JSX.Element {
  const { focus, setFocus, revealOnBoard }: ReturnType<typeof useFocus> = useFocus()
  const lit: boolean = !!focus?.segmentIds.includes(segment.id)

  return (
    <div
      data-seg={segment.id}
      className={cn('-mx-1.5 rounded-md px-1.5 py-0.5 transition-colors duration-200', lit && 'bg-claude-soft')}
    >
      <p className={cn('text-[15px] leading-6', segment.final ? 'text-foreground/90' : 'caret text-muted-foreground')}>
        <QuotedText text={segment.text} notes={segment.final ? notes : []} />
      </p>
      {segment.final && notes.length > 0 && (
        <div className="mt-1.5 mb-1 flex flex-wrap gap-1.5">
          {notes.map((n: Note): React.JSX.Element => {
            const Icon: LucideIcon = NOTE_ICON[n.kind]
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

/** The segment text with each note's quote underlined (one warm stroke). */
function QuotedText({ text, notes }: { text: string; notes: Note[] }): React.JSX.Element {
  const { setFocus, revealOnBoard }: ReturnType<typeof useFocus> = useFocus()
  type Span = { note: Note; at: number }
  const spans: Span[] = notes
    .map((n: Note): Span => ({ note: n, at: text.indexOf(n.quote) }))
    .filter((s: Span): boolean => s.at >= 0)
    .sort((a: Span, b: Span): number => a.at - b.at)
  const parts: React.ReactNode[] = []
  let cursor: number = 0
  for (const { note, at } of spans) {
    if (at < cursor) continue // overlapping quotes: keep the first
    parts.push(text.slice(cursor, at))
    parts.push(
      <mark
        role="button"
        tabIndex={0}
        onKeyDown={(event: React.KeyboardEvent<HTMLElement>): void => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            revealOnBoard({ refs: [note.id] })
          }
        }}
        key={note.id}
        data-quote-note={note.id}
        className="quote-mark inline cursor-pointer bg-transparent text-left text-inherit"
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
  return (
    <>
      {parts.map((p: React.ReactNode, i: number): React.JSX.Element => (
        <Fragment key={i}>{p}</Fragment>
      ))}
    </>
  )
}

function ActivityGroup({ items }: { items: Activity[] }): React.JSX.Element {
  const [open, setOpen]: [boolean, (value: boolean) => void] = useState(false)
  const { revealOnBoard }: ReturnType<typeof useFocus> = useFocus()
  return (
    <div className="animate-rise mt-4">
      <button
        className="flex w-full items-center gap-2 rounded-lg py-1 text-left text-sm text-muted-foreground hover:text-foreground"
        aria-expanded={open}
        onClick={(): void => setOpen(!open)}
      >
        <ClaudeMark />
        <span>
          <strong className="font-medium text-foreground">Claude</strong> updated the board
        </span>
        <span className="tabular ml-auto text-xs">
          {items.length} {items.length === 1 ? 'edit' : 'edits'}
        </span>
        <ChevronDown className={cn('size-4', open && 'rotate-180')} />
      </button>
      {open && (
        <ul className="mt-1 ml-3 flex flex-col gap-1 border-l pl-4">
          {items.map((a: Activity): React.JSX.Element => (
            <li key={a.id}>
              <button
                onClick={(): void => revealOnBoard({ target: a.target, refs: a.refs })}
                className="text-left text-sm text-muted-foreground hover:text-primary"
              >
                {a.text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

const SUGGESTION: Record<Suggestion['kind'], { icon: LucideIcon; label: string }> = {
  idea: { icon: Lightbulb, label: 'has an idea' },
  risk: { icon: TriangleAlert, label: 'flags a risk' },
  fact: { icon: Search, label: 'looked it up' },
  answer: { icon: MessageCircle, label: 'answered' },
} as const

/** Claude chiming in as a teammate: a suggestion, a risk, a looked-up fact or an answer. */
function SuggestionCard({ suggestion: s }: { suggestion: Suggestion }): React.JSX.Element {
  const { setFocus }: ReturnType<typeof useFocus> = useFocus()
  const { icon: Icon, label }: { icon: LucideIcon; label: string } = SUGGESTION[s.kind]
  return (
    <div
      className="animate-rise mt-5 rounded-2xl border border-claude/20 bg-claude-soft/60 p-4"
      onMouseEnter={() => s.segmentIds.length && setFocus({ segmentIds: s.segmentIds })}
      onMouseLeave={() => setFocus(null)}
    >
      <div className="flex items-center gap-2 text-sm">
        <ClaudeMark />
        <span className="font-medium">Claude</span>
        <span className="flex min-w-0 items-center gap-1 text-muted-foreground">
          <Icon className="size-3.5 shrink-0 text-claude" />
          <span className="truncate">{s.kind === 'answer' && s.askedBy && s.askedBy !== 'Board' ? `answered ${s.askedBy}` : label}</span>
        </span>
        <span className="tabular ml-auto font-mono text-[11px] text-muted-foreground">{clock(s.atMs)}</span>
      </div>
      <div className="mt-3">
        {s.asked && <p className="mb-1 line-clamp-2 text-[13px] text-muted-foreground">“{s.asked}”</p>}
        <p className="text-[15px] leading-snug font-semibold">{s.title}</p>
        <p className="mt-1 text-sm leading-relaxed text-foreground/80">{s.text}</p>
        {s.sources.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {s.sources.map((src: Suggestion['sources'][number]): React.JSX.Element => (
              <Badge
                key={src.url}
                asChild
                variant="outline"
                className="max-w-full gap-1 bg-background font-normal text-muted-foreground hover:text-foreground"
              >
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

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** What the teammate is doing right now, at the end of the transcript. */
function HelperLine({ state }: { state: HelperState }): React.JSX.Element | null {
  if (state === 'idle') return null
  return (
    <div role="status" className="animate-rise flex items-center gap-2 px-4 py-2 text-sm text-muted-foreground">
      <ClaudeMark className="animate-pulse" />
      {state === 'searching' ? 'Claude is searching the web…' : 'Claude is thinking…'}
    </div>
  )
}

const QUICK_ASKS: ReadonlyArray<readonly [string, string, LucideIcon]> = [
  ['Find gaps', 'What are we missing?', Search],
  ['Sort notes', 'Sort the stickies', ListTodo],
  ['Diagram', 'Draw this as a diagram', Workflow],
]

function AskBox({ roomId, scripted }: { roomId: string; scripted: boolean }): React.JSX.Element {
  const [text, setText]: [string, (value: string) => void] = useState('')
  type SendState = 'idle' | 'sending' | 'sent' | 'error'
  const [state, setState]: [SendState, (value: SendState) => void] = useState<SendState>('idle')

  useEffect((): (() => void) | undefined => {
    if (state !== 'sent' && state !== 'error') return
    const timer: ReturnType<typeof setTimeout> = setTimeout((): void => setState('idle'), 2500)
    return (): void => clearTimeout(timer)
  }, [state])

  async function send(value: string): Promise<void> {
    const ask: string = value.trim()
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

  const feedback: string =
    state === 'error'
      ? 'Could not send'
      : state === 'sending'
        ? 'Sending…'
        : state === 'sent'
          ? scripted
            ? 'Sent · Replay is scripted'
            : 'Sent to Claude'
          : scripted
            ? 'Scripted replay'
            : 'Enter to send'
  return (
    <form
      className="flex shrink-0 flex-col gap-3 border-t p-4"
      onSubmit={(event: React.FormEvent<HTMLFormElement>): void => {
        event.preventDefault()
        void send(text)
      }}
    >
      <div className="flex flex-wrap gap-1.5">
        {QUICK_ASKS.map(([label, prompt, Icon]: readonly [string, string, LucideIcon]): React.JSX.Element => (
          <Button
            key={prompt}
            type="button"
            variant="outline"
            size="sm"
            title={prompt}
            aria-label={prompt}
            disabled={state === 'sending'}
            onClick={(): void => void send(prompt)}
          >
            <Icon data-icon="inline-start" />
            {label}
          </Button>
        ))}
      </div>
      <InputGroup className="shadow-xs">
        <InputGroupTextarea
          id="meeting-ask"
          aria-label="Ask Claude"
          value={text}
          placeholder="Ask Claude about the meeting…"
          rows={2}
          className="px-3 pt-3"
          onChange={(e: React.ChangeEvent<HTMLTextAreaElement>): void => setText(e.target.value)}
          onKeyDown={(e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void send(text)
            }
          }}
        />
        <InputGroupAddon align="block-end">
          <ClaudeMark />
          <span className="text-xs" role="status">
            {feedback}
          </span>
          <Button
            type="submit"
            className="ml-auto"
            size="icon"
            disabled={!text.trim() || state === 'sending'}
            aria-label="Send"
          >
            <ArrowUp />
          </Button>
        </InputGroupAddon>
      </InputGroup>
    </form>
  )
}

/** Claude's small mark: its colour with a spark. */
export function ClaudeMark({ className }: { className?: string }): React.JSX.Element {
  return (
    <span
      className={cn(
        'flex size-6 shrink-0 items-center justify-center rounded-full bg-claude-soft text-claude',
        className,
      )}
    >
      <svg viewBox="0 0 16 16" className="size-4" aria-hidden>
        <path
          d="M8 1.5v13M1.5 8h13M3.4 3.4l9.2 9.2M12.6 3.4l-9.2 9.2"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    </span>
  )
}
