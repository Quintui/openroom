'use client'

import { useValue, type Editor } from 'tldraw'
import {
  ArrowUpRight,
  CircleCheck,
  CircleHelp,
  Crosshair,
  Eraser,
  Hand,
  ListTodo,
  Maximize,
  Minus,
  MousePointer2,
  Pencil,
  Plus,
  StickyNote,
  Type,
} from 'lucide-react'
import type { Note, Room } from '@openroom/shared'
import { Button } from '@/components/ui/button'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { Kbd } from '@/components/ui/kbd'
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { NOTE_LABEL } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useFocus } from '../focus'
import { CLAUDE, fitAll } from './whiteboard'

/**
 * The shadcn chrome around the canvas (the canvas itself is tldraw):
 *
 *   ┌ Now discussing ──────────┐                      ┌ 2 decided · 3 actions · 1 open ┐
 *   │ title, gist, agenda      │                      └────────────────────────────────┘
 *   └──────────────────────────┘                        idea · decision · action … legend
 *
 *                             [ tools ]                         [ − 80% + ⤢ · Follow ]
 */
export function BoardChrome({ editor, room, empty }: { editor: Editor; room: Room; empty: boolean }) {
  return (
    <>
      <div className="pointer-events-none absolute inset-x-4 top-4 z-10 flex items-start justify-between gap-4">
        <NowDiscussing room={room} />
        <div className="flex flex-col items-end gap-2">
          <Outcomes notes={room.notes} />
          {!empty && <Legend />}
        </div>
      </div>
      {empty && <EmptyHint ended={room.status === 'ended'} />}
      <div className="pointer-events-none absolute inset-x-4 bottom-4 z-10 flex items-end justify-between gap-4">
        <div />
        <Tools editor={editor} />
        <Camera editor={editor} />
      </div>
    </>
  )
}

const panel = 'pointer-events-auto rounded-xl border bg-background/95 shadow-sm backdrop-blur-md'

function NowDiscussing({ room }: { room: Room }) {
  const topics = room.board.topics
  const now = topics.at(-1)
  if (!now) return <div />
  return (
    <div key={now.id} className={cn(panel, 'animate-rise max-w-[420px] px-4 py-3')}>
      <div className="flex items-center gap-2">
        <span className="text-xs text-muted-foreground">{room.status === 'ended' ? 'Last topic' : 'Now discussing'}</span>
        {topics.length > 1 && (
          <HoverCard openDelay={120}>
            <HoverCardTrigger asChild>
              <button className="tabular ml-auto rounded-md px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground">
                Agenda · {topics.length}
              </button>
            </HoverCardTrigger>
            <HoverCardContent align="start" className="w-[340px]">
              <ol className="space-y-2">
                {topics.map((t, i) => (
                  <li key={t.id} className="flex gap-3 text-sm">
                    <span className="tabular w-4 font-mono text-xs leading-5 text-muted-foreground">{i + 1}</span>
                    <span className={cn(t === now ? 'font-medium' : 'text-muted-foreground')}>{t.title}</span>
                  </li>
                ))}
              </ol>
            </HoverCardContent>
          </HoverCard>
        )}
      </div>
      <p className="mt-1 text-[15px] font-semibold tracking-tight">{now.title}</p>
      <p className="mt-0.5 text-sm leading-snug text-muted-foreground">{now.gist}</p>
    </div>
  )
}

/** What the meeting produced: the structured view that survives the call (and exports as Markdown). */
function Outcomes({ notes }: { notes: Note[] }) {
  const { revealOnBoard } = useFocus()
  const decisions = notes.filter(n => n.kind === 'decision')
  const actions = notes.filter(n => n.kind === 'action')
  const open = notes.filter(n => n.kind === 'question' && !n.answer)
  const groups = [
    { key: 'decision', icon: CircleCheck, items: decisions, label: `${decisions.length} decided` },
    { key: 'action', icon: ListTodo, items: actions, label: `${actions.length} action${actions.length === 1 ? '' : 's'}` },
    { key: 'question', icon: CircleHelp, items: open, label: `${open.length} open` },
  ].filter(g => g.items.length)
  if (!groups.length) return <div />

  return (
    <div className={cn(panel, 'animate-rise flex items-center gap-1 p-1')}>
      {groups.map(g => (
        <HoverCard key={g.key} openDelay={80}>
          <HoverCardTrigger asChild>
            <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground">
              <g.icon className="text-claude" />
              <span className="tabular">{g.label}</span>
            </Button>
          </HoverCardTrigger>
          <HoverCardContent align="end" className="w-[360px] p-2">
            <p className="px-2 pt-1 pb-2 text-xs text-muted-foreground">{NOTE_LABEL[g.key as Note['kind']]}s</p>
            <ul>
              {g.items.map(n => (
                <li key={n.id}>
                  <button
                    onClick={() => revealOnBoard({ refs: [n.id] })}
                    className="w-full rounded-md px-2 py-1.5 text-left text-sm leading-snug hover:bg-muted"
                  >
                    {n.text}
                    {n.owner && (
                      <span className="text-muted-foreground">
                        {' '}
                        · {n.owner}
                        {n.due ? `, ${n.due}` : ''}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </HoverCardContent>
        </HoverCard>
      ))}
    </div>
  )
}

const LEGEND = [
  ['Idea', '#fff1b8'],
  ['Decision', '#d9f2df'],
  ['Action', '#dceaff'],
  ['Question', '#e9e3ff'],
  ['Number', '#ebebee'],
] as const

function Legend() {
  return (
    <div className={cn(panel, 'animate-rise flex items-center gap-3 px-3 py-2')}>
      {LEGEND.map(([label, color]) => (
        <span key={label} className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className="size-2.5 rounded-full ring-1 ring-black/10 ring-inset" style={{ background: color }} />
          {label}
        </span>
      ))}
    </div>
  )
}

const TOOLS = [
  { id: 'select', icon: MousePointer2, label: 'Select', kbd: 'V' },
  { id: 'hand', icon: Hand, label: 'Pan', kbd: 'H' },
  { id: 'note', icon: StickyNote, label: 'Sticky note', kbd: 'N' },
  { id: 'draw', icon: Pencil, label: 'Draw', kbd: 'D' },
  { id: 'text', icon: Type, label: 'Text', kbd: 'T' },
  { id: 'arrow', icon: ArrowUpRight, label: 'Arrow', kbd: 'A' },
  { id: 'eraser', icon: Eraser, label: 'Eraser', kbd: 'E' },
] as const

function Tools({ editor }: { editor: Editor }) {
  const current = useValue('tool', () => editor.getCurrentToolId(), [editor])
  return (
    <div className={cn(panel, 'flex items-center gap-0.5 p-1')}>
      {TOOLS.map(t => (
        <Tooltip key={t.id}>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t.label}
              aria-pressed={current === t.id}
              onClick={() => editor.setCurrentTool(t.id)}
              className={cn('text-muted-foreground', current === t.id && 'bg-muted text-foreground')}
            >
              <t.icon />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" className="flex items-center gap-2">
            {t.label} <Kbd>{t.kbd}</Kbd>
          </TooltipContent>
        </Tooltip>
      ))}
    </div>
  )
}

const LICENCE_BADGE_W = process.env.NEXT_PUBLIC_TLDRAW_LICENSE_KEY ? 0 : 150

function Camera({ editor }: { editor: Editor }) {
  const zoom = useValue('zoom', () => Math.round(editor.getZoomLevel() * 100), [editor])
  const { resumeFollow } = useFocus()
  const follow = useValue('following Claude', () => editor.getInstanceState().followingUserId === CLAUDE, [editor])

  return (
    // leaves room for tldraw's licence badge in the bottom-right corner (gone with a licence key)
    <div className={cn(panel, 'flex items-center gap-0.5 p-1')} style={{ marginRight: LICENCE_BADGE_W }}>
      <Button variant="ghost" size="icon" aria-label="Zoom out" className="text-muted-foreground" onClick={() => editor.zoomOut(undefined, { animation: { duration: 200 } })}>
        <Minus />
      </Button>
      <span className="tabular w-11 text-center font-mono text-xs text-muted-foreground">{zoom}%</span>
      <Button variant="ghost" size="icon" aria-label="Zoom in" className="text-muted-foreground" onClick={() => editor.zoomIn(undefined, { animation: { duration: 200 } })}>
        <Plus />
      </Button>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Show everything" className="text-muted-foreground" onClick={() => fitAll(editor)}>
            <Maximize />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top">Show the whole board</TooltipContent>
      </Tooltip>
      <Separator orientation="vertical" className="mx-1 h-5" />
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            aria-pressed={follow}
            onClick={() => {
              if (follow) return editor.stopFollowingUser()
              resumeFollow()
              editor.startFollowingUser(CLAUDE)
            }}
            className={cn('gap-1.5', follow ? 'bg-claude-soft text-claude hover:bg-claude-soft hover:text-claude' : 'text-muted-foreground')}
          >
            <Crosshair />
            {follow ? 'Following Claude' : 'Follow Claude'}
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top">
          {follow ? 'You see what Claude sees. Pan or zoom to look around on your own.' : 'Go to Claude and follow its cursor'}
        </TooltipContent>
      </Tooltip>
    </div>
  )
}

function EmptyHint({ ended }: { ended: boolean }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 text-center">
      <span className="flex items-center gap-2 text-xs text-muted-foreground">
        {!ended && <span className="size-1.5 animate-pulse rounded-full bg-claude" />}
        {ended ? 'Meeting ended' : 'Claude is listening'}
      </span>
      <h2 className="text-2xl font-semibold tracking-tight">
        {ended ? 'Nothing made it onto the board' : 'Stickies appear as people talk'}
      </h2>
      {!ended && (
        <p className="max-w-[400px] text-sm text-muted-foreground">
          Ideas, decisions, actions and open questions land here on their own. Say “Claude, sort these…” or “Claude, draw
          …” to ask for more.
        </p>
      )}
    </div>
  )
}
