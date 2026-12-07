'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  CalendarDays,
  CircleCheck,
  CircleHelp,
  Columns3,
  Hash,
  ListTodo,
  Milestone as MilestoneIcon,
  Network,
  Sparkles,
} from 'lucide-react'
import type { Activity, Comparison, Note, Room, TranscriptSegment } from '@openroom/shared'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { clock, duration, meetingNow } from '@/lib/format'
import { cn } from '@/lib/utils'
import { Diagram } from './diagram'
import { useFocus, useSourceLink } from './focus'

/**
 * The board: what the meeting has produced so far. It starts empty and fills
 * in as people talk. Blocks only appear once they have something in them:
 *
 *   Now discussing   the current topic, its gist, and the agenda so far
 *   Diagram          how the thing they're discussing works
 *   Decisions · Action items
 *   Comparison       options side by side, the chosen one marked
 *   Timeline         dates and deadlines that came up
 *   Open questions · Key numbers
 */
export function Board({ room }: { room: Room }) {
  const { touchBoard, following } = useFocus()
  const scroller = useRef<HTMLElement>(null)
  const { board, notes, segments } = room
  const segById = useMemo(() => new Map(segments.map(s => [s.id, s])), [segments])
  const by = (k: Note['kind']) => notes.filter(n => n.kind === k)
  const decisions = by('decision')
  const actions = by('action')
  const questions = by('question')
  const numbers = by('number')

  // follow along: scroll to the block Claude just changed (unless the reader is scrolling)
  const last = room.activity.at(-1)
  useEffect(() => {
    if (!last || !following()) return
    const el = scroller.current?.querySelector(`[data-block="${blockOf(last)}"]`)
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [last, following])

  const empty =
    board.topics.length === 0 &&
    board.diagram.nodes.length === 0 &&
    board.comparisons.length === 0 &&
    board.milestones.length === 0 &&
    notes.length === 0

  return (
    <main
      ref={scroller}
      onWheel={touchBoard}
      onTouchMove={touchBoard}
      className="canvas-dots relative min-h-0 overflow-y-auto"
    >
      {empty ? (
        <EmptyBoard ended={room.status === 'ended'} />
      ) : (
        <div className="mx-auto flex max-w-[1040px] flex-col gap-4 px-6 pt-6 pb-16">
          {board.topics.length > 0 && <NowCard room={room} />}

          {board.diagram.nodes.length > 0 && (
            <Block
              id="diagram"
              icon={Network}
              label="Diagram"
              title={board.diagram.title || 'Diagram'}
              meta={`${board.diagram.nodes.length} parts`}
              changed={changeKey(room.activity, 'diagram')}
            >
              <div className="px-5 pt-1 pb-5">
                <Diagram diagram={board.diagram} />
              </div>
            </Block>
          )}

          <Row>
            {decisions.length > 0 && (
              <Block id="decisions" icon={CircleCheck} label="Decisions" meta={String(decisions.length)} changed={decisions.length}>
                <NoteList>
                  {decisions.map(n => (
                    <NoteRow key={n.id} note={n} seg={segById.get(n.segmentId)}>
                      <CircleCheck className="mt-0.5 size-[18px] shrink-0 text-primary" />
                    </NoteRow>
                  ))}
                </NoteList>
              </Block>
            )}
            {actions.length > 0 && (
              <Block id="actions" icon={ListTodo} label="Action items" meta={String(actions.length)} changed={actions.length}>
                <NoteList>
                  {actions.map(n => (
                    <ActionRow key={n.id} note={n} seg={segById.get(n.segmentId)} />
                  ))}
                </NoteList>
              </Block>
            )}
          </Row>

          {board.comparisons.map(c => (
            <ComparisonBlock key={c.id} comparison={c} changed={changeKey(room.activity, 'comparison')} />
          ))}

          {board.milestones.length > 0 && (
            <Block
              id="timeline"
              icon={CalendarDays}
              label="Timeline"
              meta={board.milestones.length === 1 ? '1 date' : `${board.milestones.length} dates`}
              changed={changeKey(room.activity, 'timeline')}
            >
              <Timeline room={room} />
            </Block>
          )}

          <Row>
            {questions.length > 0 && (
              <Block
                id="questions"
                icon={CircleHelp}
                label="Questions"
                meta={`${questions.filter(q => !q.answer).length} open`}
                changed={`${questions.length}:${questions.filter(q => q.answer).length}`}
              >
                <NoteList>
                  {questions.map(n => (
                    <QuestionRow key={n.id} note={n} seg={segById.get(n.segmentId)} />
                  ))}
                </NoteList>
              </Block>
            )}
            {numbers.length > 0 && (
              <Block id="numbers" icon={Hash} label="Key numbers" meta={String(numbers.length)} changed={numbers.length}>
                <Numbers notes={numbers} />
              </Block>
            )}
          </Row>
        </div>
      )}
    </main>
  )
}

const blockOf = (a: Activity) => (a.target === 'notes' ? 'questions' : a.target === 'topic' ? 'now' : a.target)
const changeKey = (activity: Activity[], target: Activity['target']) => activity.findLast(a => a.target === target)?.id

/** Two blocks side by side; one block alone takes the full width. */
function Row({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-[repeat(auto-fit,minmax(340px,1fr))] items-start gap-4">{children}</div>
}

function Block({
  id,
  icon: Icon,
  label,
  title,
  meta,
  changed,
  children,
}: {
  id: string
  icon: React.ComponentType<{ className?: string }>
  label: string
  title?: string
  meta?: string
  changed?: unknown
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    ref.current?.animate(
      [{ outlineColor: 'var(--b-accent-bright)' }, { outlineColor: 'transparent' }],
      { duration: 1600, easing: 'cubic-bezier(.2,.7,.2,1)' },
    )
  }, [changed])

  return (
    <Card
      ref={ref}
      data-block={id}
      className="animate-rise gap-0 py-0 outline-2 outline-offset-2 outline-transparent"
    >
      <div className="flex items-center gap-2.5 px-5 pt-4 pb-3">
        <Icon className="size-4 text-ink-2" />
        <span className="eyebrow">{label}</span>
        {title && <span className="truncate text-[15px] font-semibold text-ink">{title}</span>}
        {meta && <span className="eyebrow tabular ml-auto text-ink-3">{meta}</span>}
      </div>
      {children}
    </Card>
  )
}

// ── Now discussing ───────────────────────────────────────────────────────────

function NowCard({ room }: { room: Room }) {
  const { revealSegment } = useFocus()
  const topics = room.board.topics
  const current = topics.at(-1)!
  const now = meetingNow(room.segments)
  const ended = room.status === 'ended'
  const spans = topics.map((t, i) => ({ topic: t, ms: (topics[i + 1]?.startMs ?? now) - t.startMs }))
  const total = Math.max(1, spans.reduce((a, s) => a + s.ms, 0))
  const segAt = (ms: number) => room.segments.find(s => s.startMs >= ms - 1)

  return (
    <Card data-block="now" className="animate-rise gap-0 px-6 py-5">
      <div className="flex items-center gap-2.5">
        {!ended && <span className="size-2 animate-pulse rounded-full bg-brand" />}
        <span className="eyebrow">{ended ? 'Last topic' : 'Now discussing'}</span>
        <span className="eyebrow tabular ml-auto text-ink-3">
          {ended ? `${clock(now)} total` : `${clock(now - current.startMs)} on this`} · {topics.length}{' '}
          {topics.length === 1 ? 'topic' : 'topics'}
        </span>
      </div>
      <div key={current.id} className="animate-rise mt-3">
        <h2 className="text-[30px] leading-[1.1] font-semibold tracking-[-0.03em] text-balance">{current.title}</h2>
        <p key={current.gist} className="animate-rise mt-2 max-w-[760px] text-[17px] leading-snug text-ink-2">
          {current.gist}
        </p>
      </div>

      {/* the agenda so far, each topic as wide as the time spent on it */}
      <div className="mt-5 flex gap-2">
        {spans.map(({ topic, ms }, i) => {
          const isNow = i === spans.length - 1
          return (
            <Tooltip key={topic.id}>
              <TooltipTrigger asChild>
                <button
                  className="group min-w-[72px] text-left"
                  style={{ flexGrow: ms / total, flexBasis: 0 }}
                  onClick={() => {
                    const s = segAt(topic.startMs)
                    if (s) revealSegment(s.id)
                  }}
                >
                  <span
                    className={cn(
                      'block h-1.5 rounded-[2px] transition-colors',
                      isNow && !ended ? 'bg-brand' : 'bg-fill-2 group-hover:bg-ink-3/40',
                    )}
                  />
                  <span className={cn('mt-2 block truncate text-[13px]', isNow ? 'font-medium text-ink' : 'text-ink-2')}>
                    {topic.title}
                  </span>
                  <span className="eyebrow tabular block text-ink-3">{duration(ms)}</span>
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="max-w-[280px] text-[13px]">
                {topic.gist}
              </TooltipContent>
            </Tooltip>
          )
        })}
      </div>
    </Card>
  )
}

// ── Notes ────────────────────────────────────────────────────────────────────

function NoteList({ children }: { children: React.ReactNode }) {
  return <ul className="px-2 pb-2">{children}</ul>
}

function Source({ seg }: { seg?: TranscriptSegment }) {
  if (!seg) return null
  return (
    <span className="text-[13px] text-ink-2">
      {seg.speaker} <span className="font-mono tabular text-ink-3">{clock(seg.startMs)}</span>
    </span>
  )
}

function NoteRow({
  note,
  seg,
  children,
  extra,
}: {
  note: Note
  seg?: TranscriptSegment
  children?: React.ReactNode
  extra?: React.ReactNode
}) {
  const { active, props } = useSourceLink([note.segmentId], note.id)
  return (
    <li
      data-note={note.id}
      {...props}
      className={cn(
        'animate-rise flex cursor-pointer gap-3 rounded-lg px-3 py-2.5 transition-colors duration-200 hover:bg-fill',
        active && 'bg-brand-soft hover:bg-brand-soft',
      )}
    >
      {children}
      <div className="min-w-0 flex-1">
        <div className="text-[15px] leading-snug font-medium">{note.text}</div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          {extra}
          <Source seg={seg} />
        </div>
      </div>
    </li>
  )
}

function ActionRow({ note, seg }: { note: Note; seg?: TranscriptSegment }) {
  const [done, setDone] = useState(false)
  return (
    <NoteRow
      note={note}
      seg={seg}
      extra={
        <>
          {note.owner && <span className="text-[13px] font-medium text-ink">{note.owner}</span>}
          {note.due && (
            <Badge variant="outline" className="h-5 border-line-2 px-1.5 font-mono text-[12px] tracking-wide text-ink-2 uppercase">
              {note.due}
            </Badge>
          )}
        </>
      }
    >
      <Checkbox
        checked={done}
        onCheckedChange={v => setDone(v === true)}
        onClick={e => e.stopPropagation()}
        className="mt-0.5 size-[18px]"
        aria-label={`Mark "${note.text}" done`}
      />
    </NoteRow>
  )
}

function QuestionRow({ note, seg }: { note: Note; seg?: TranscriptSegment }) {
  const answered = !!note.answer
  return (
    <NoteRow
      note={note}
      seg={seg}
      extra={
        answered && (
          <span className="animate-rise w-full text-[14px] text-good">
            <span className="font-medium">Answered:</span> {note.answer!.text}
          </span>
        )
      }
    >
      {answered ? (
        <CircleCheck className="mt-0.5 size-[18px] shrink-0 text-good" />
      ) : (
        <CircleHelp className="mt-0.5 size-[18px] shrink-0 text-ink-2" />
      )}
    </NoteRow>
  )
}

function Numbers({ notes }: { notes: Note[] }) {
  return (
    <div className="grid grid-cols-2 border-t">
      {notes.map(n => (
        <NumberTile key={n.id} note={n} />
      ))}
    </div>
  )
}

function NumberTile({ note }: { note: Note }) {
  const { active, props } = useSourceLink([note.segmentId], note.id)
  return (
    <button
      data-note={note.id}
      {...props}
      className={cn('animate-rise border-b px-5 py-4 text-left transition-colors even:border-l hover:bg-fill', active && 'bg-brand-soft hover:bg-brand-soft')}
    >
      <div className="tabular text-[30px] leading-none font-semibold tracking-[-0.03em]">{note.value}</div>
      <div className="mt-2 text-[14px] leading-snug text-ink-2">{note.text}</div>
    </button>
  )
}

// ── Comparison ───────────────────────────────────────────────────────────────

function ComparisonBlock({ comparison: c, changed }: { comparison: Comparison; changed?: string }) {
  const { active, props } = useSourceLink(c.segmentIds)
  const decided = c.options.some(o => o.chosen)
  return (
    <Block
      id="comparison"
      icon={Columns3}
      label="Options"
      title={c.title}
      meta={decided ? 'decided' : `${c.options.length} options`}
      changed={changed}
    >
      <div {...props} className={cn('cursor-pointer px-2 pb-2 transition-colors', active && '[&_td]:bg-brand-soft/40')}>
        <Table className="table-fixed">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-[150px]" />
              {c.options.map(o => (
                <TableHead key={o.label} className={cn('h-11 px-3 text-[15px] font-semibold text-ink', o.chosen && 'bg-brand-soft/45')}>
                  <span className="flex items-center gap-2">
                    {o.label}
                    {o.chosen && (
                      <Badge className="animate-rise h-5 bg-primary px-1.5 text-[12px]">
                        <CircleCheck /> Chosen
                      </Badge>
                    )}
                  </span>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {c.rows.map(r => (
              <TableRow key={r.criterion} className="animate-rise hover:bg-transparent">
                <TableCell className="eyebrow px-3 py-3 align-top whitespace-normal">{r.criterion}</TableCell>
                {c.options.map((o, i) => (
                  <TableCell
                    key={o.label}
                    className={cn(
                      'px-3 py-3 align-top text-[15px] whitespace-normal',
                      o.chosen ? 'bg-brand-soft/45 text-ink' : decided ? 'text-ink-2' : 'text-ink',
                    )}
                  >
                    {r.cells[i] ?? '—'}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Block>
  )
}

// ── Timeline ─────────────────────────────────────────────────────────────────

function Timeline({ room }: { room: Room }) {
  const ms = room.board.milestones
  return (
    <div className="overflow-x-auto px-5 pb-5">
      <ol className="relative grid min-w-max gap-4" style={{ gridTemplateColumns: `repeat(${ms.length}, minmax(150px, 1fr))` }}>
        <span className="absolute top-[5px] right-0 left-0 h-px bg-line-2" aria-hidden />
        {ms.map(m => (
          <MilestoneItem key={m.id} milestone={m} />
        ))}
      </ol>
    </div>
  )
}

function MilestoneItem({ milestone: m }: { milestone: Room['board']['milestones'][number] }) {
  const { active, props } = useSourceLink([m.segmentId])
  return (
    <li className="animate-rise relative">
      <button {...props} className={cn('-mx-2 block rounded-lg px-2 pb-1.5 text-left transition-colors hover:bg-fill', active && 'bg-brand-soft')}>
        <span className="relative z-10 block size-[11px] rounded-full border-2 border-surface bg-ink" />
        <span className="eyebrow mt-3 flex items-center gap-1.5 text-ink">
          <MilestoneIcon className="size-3.5 text-ink-2" />
          {m.date}
        </span>
        <span className="mt-1 block text-[15px] leading-snug font-medium">{m.text}</span>
        {m.owner && <span className="mt-0.5 block text-[13px] text-ink-2">{m.owner}</span>}
      </button>
    </li>
  )
}

// ── Empty ────────────────────────────────────────────────────────────────────

const WILL_APPEAR = [
  { icon: Sparkles, label: 'Agenda' },
  { icon: CircleCheck, label: 'Decisions' },
  { icon: ListTodo, label: 'Action items' },
  { icon: Network, label: 'Diagram' },
  { icon: Columns3, label: 'Options' },
  { icon: CalendarDays, label: 'Timeline' },
]

function EmptyBoard({ ended }: { ended: boolean }) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-8 text-center">
      <span className="eyebrow flex items-center gap-2">
        {!ended && <span className="size-2 animate-pulse rounded-full bg-brand" />}
        {ended ? 'Meeting ended' : 'Listening'}
      </span>
      <h2 className="mt-4 max-w-[620px] text-[40px] leading-[1.06] font-semibold tracking-[-0.035em] text-balance">
        {ended ? 'Nothing made it onto the board.' : (
          <>
            The board fills in <span className="text-ink-3">as you talk.</span>
          </>
        )}
      </h2>
      <p className="mt-4 max-w-[520px] text-[17px] leading-snug text-ink-2">
        Decisions, action items, a diagram of what you&apos;re building and the dates that come up, each one linked
        to the moment it was said.
      </p>
      <div className="mt-8 grid grid-cols-3 gap-2">
        {WILL_APPEAR.map(({ icon: Icon, label }) => (
          <div key={label} className="flex items-center gap-2 rounded-lg border border-dashed border-line-2 bg-surface px-3 py-2 text-[14px] text-ink-2">
            <Icon className="size-4 text-ink-3" />
            {label}
          </div>
        ))}
      </div>
    </div>
  )
}
