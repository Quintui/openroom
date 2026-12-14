'use client'

import { useValue, type Editor } from 'tldraw'
import {
  ArrowUpRight,
  Sparkles,
  Crosshair,
  Eraser,
  Hand,
  Maximize,
  Minus,
  MousePointer2,
  Pencil,
  Plus,
  StickyNote,
  Type,
} from 'lucide-react'
import type { Room } from '@openroom/shared'
import { Button } from '@/components/ui/button'
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from '@/components/ui/empty'
import { Kbd } from '@/components/ui/kbd'
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { useFocus } from '../focus'
import { CLAUDE, fitAll } from './whiteboard'

type ChromeProps = { editor: Editor; room: Room; empty: boolean; onAsk: () => void }

export function BoardChrome({ editor, room, empty, onAsk }: ChromeProps): React.JSX.Element {
  const ended: boolean = room.status === 'ended'
  return (
    <>
      {empty && <EmptyHint ended={ended} />}
      <div className="pointer-events-none absolute inset-x-3 bottom-12 z-10 flex flex-wrap @min-[890px]:bottom-4 items-center justify-center gap-2 @min-[760px]:gap-5">
        <Camera editor={editor} ended={ended} />
        <Tools editor={editor} onAsk={ended ? undefined : onAsk} />
      </div>
    </>
  )
}

type DrawingTool = { id: string; icon: typeof Hand; label: string; kbd: string }
const TOOLS: readonly DrawingTool[] = [
  { id: 'select', icon: MousePointer2, label: 'Select', kbd: 'V' },
  { id: 'hand', icon: Hand, label: 'Pan', kbd: 'H' },
  { id: 'note', icon: StickyNote, label: 'Sticky note', kbd: 'N' },
  { id: 'draw', icon: Pencil, label: 'Draw', kbd: 'D' },
  { id: 'text', icon: Type, label: 'Text', kbd: 'T' },
  { id: 'arrow', icon: ArrowUpRight, label: 'Arrow', kbd: 'A' },
  { id: 'eraser', icon: Eraser, label: 'Eraser', kbd: 'E' },
] as const

function Tools({ editor, onAsk }: { editor: Editor; onAsk?: () => void }): React.JSX.Element {
  const current: string = useValue('tool', () => editor.getCurrentToolId(), [editor])
  return (
    <div className="board-dock max-w-full overflow-x-auto">
      {TOOLS.map((t: DrawingTool): React.JSX.Element => (
        <Tooltip key={t.id}>
          <TooltipTrigger asChild>
            <Button
              variant={current === t.id ? 'default' : 'ghost'}
              size="icon"
              aria-label={t.label}
              aria-pressed={current === t.id}
              onClick={() => editor.setCurrentTool(t.id)}
            >
              <t.icon />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" className="flex items-center gap-2">
            {t.label} <Kbd>{t.kbd}</Kbd>
          </TooltipContent>
        </Tooltip>
      ))}
      {onAsk && (
        <>
          <Separator orientation="vertical" className="mx-1" />
          <Button variant="secondary" onClick={onAsk} aria-label="Ask Claude" className="bg-claude-soft text-claude hover:bg-claude-soft/70">
            <Sparkles className="text-claude" />
            <span className="hidden @min-[540px]:inline">Ask Claude</span>
          </Button>
        </>
      )}
    </div>
  )
}

function Camera({ editor, ended }: { editor: Editor; ended: boolean }): React.JSX.Element {
  const zoom: number = useValue('zoom', () => Math.round(editor.getZoomLevel() * 100), [editor])
  const { resumeFollow }: ReturnType<typeof useFocus> = useFocus()
  const follow: boolean = useValue('following Claude', () => editor.getInstanceState().followingUserId === CLAUDE, [
    editor,
  ])

  return (
    <div className="board-dock">
      <Button
        variant="ghost"
        size="icon"
        aria-label="Zoom out"
        className="text-muted-foreground"
        onClick={() => editor.zoomOut(undefined, { animation: { duration: 200 } })}
      >
        <Minus />
      </Button>
      <span className="tabular w-11 text-center font-mono text-xs text-muted-foreground">{zoom}%</span>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Zoom in"
        className="text-muted-foreground"
        onClick={() => editor.zoomIn(undefined, { animation: { duration: 200 } })}
      >
        <Plus />
      </Button>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Show everything"
            className="text-muted-foreground"
            onClick={() => fitAll(editor)}
          >
            <Maximize />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top">Show the whole board</TooltipContent>
      </Tooltip>
      {!ended && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              aria-label={follow ? 'Stop following Claude' : 'Follow Claude'}
              aria-pressed={follow}
              onClick={() => {
                if (follow) return editor.stopFollowingUser()
                resumeFollow()
                editor.startFollowingUser(CLAUDE)
              }}
              className={cn(
                'gap-1.5',
                follow ? 'bg-claude-soft text-claude hover:bg-claude-soft hover:text-claude' : 'text-muted-foreground',
              )}
            >
              <Crosshair />
              <span className="hidden @min-[900px]:inline">{follow ? 'Following Claude' : 'Follow Claude'}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top">
            {follow
              ? 'You see what Claude sees. Pan or zoom to look around on your own.'
              : 'Go to Claude and follow its cursor'}
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  )
}

function EmptyHint({ ended }: { ended: boolean }): React.JSX.Element {
  return (
    <Empty className="pointer-events-none absolute inset-0 pb-28">
      <EmptyHeader>
        <Sparkles className="mb-2 size-6 text-claude" />
        <EmptyTitle>{ended ? 'No meeting notes on the board' : 'Claude is listening'}</EmptyTitle>
        <EmptyDescription>
          {ended
            ? 'You can still draw or add sticky notes.'
            : 'Ideas and decisions appear here as you talk. Ask Claude to sketch a diagram or sort the notes.'}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}
