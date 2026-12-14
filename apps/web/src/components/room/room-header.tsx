'use client'

import { useState } from 'react'
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  Link2,
  Loader2,
  PanelRight,
  PenLine,
  Radio,
  type LucideIcon,
} from 'lucide-react'
import type { Room } from '@openroom/shared'
import { Logo } from '@/components/brand'
import { People } from '@/components/people'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { clock, meetingNow, toMarkdown } from '@/lib/format'
import { cn } from '@/lib/utils'

type Status = { label: string; icon: LucideIcon }
const STATUS: Record<Room['status'], Status> = {
  joining: { label: 'Joining the call', icon: Loader2 },
  listening: { label: 'Listening', icon: Radio },
  thinking: { label: 'Thinking', icon: Loader2 },
  drawing: { label: 'Drawing', icon: PenLine },
  ended: { label: 'Meeting ended', icon: Check },
}

type HeaderProps = { room: Room; panelOpen: boolean; togglePanel: () => void }
type CopyKind = 'link' | 'md'
type Feedback = CopyKind | 'error' | null

export function RoomHeader({ room, panelOpen, togglePanel }: HeaderProps): React.JSX.Element {
  const [copied, setCopied]: [Feedback, (kind: Feedback) => void] = useState<Feedback>(null)
  async function copy(what: CopyKind): Promise<void> {
    try {
      await navigator.clipboard.writeText(what === 'md' ? toMarkdown(room) : location.href)
      setCopied(what)
    } catch {
      setCopied('error')
    }
    setTimeout((): void => setCopied(null), 1800)
  }

  return (
    <header className="flex h-16 min-w-0 items-center gap-2 border-b bg-background px-3 sm:gap-4 sm:px-5">
      <a href="/" className="flex items-center gap-2 rounded-lg" aria-label="openroom home">
        <Logo />
        <span className="hidden text-lg font-bold tracking-tighter xl:inline">openroom</span>
      </a>
      <span className="hidden h-6 border-l sm:block" />
      <MeetingMenu room={room} copyNotes={(): void => void copy('md')} />
      <MeetingStatus room={room} />
      <div className="ml-auto hidden shrink-0 sm:block">
        <People names={room.participants} />
      </div>
      <Button className="h-9 max-sm:ml-auto" onClick={(): void => void copy('link')} aria-label="Copy board link">
        {copied === 'link' ? <Check /> : <Link2 />}
        <span className="hidden sm:inline" aria-live="polite">
          {copied === 'link'
            ? 'Copied'
            : copied === 'md'
              ? 'Notes copied'
              : copied === 'error'
                ? 'Copy failed'
                : 'Share'}
        </span>
      </Button>
      <Button
        variant={panelOpen ? 'secondary' : 'ghost'}
        size="icon-lg"
        aria-expanded={panelOpen}
        aria-controls="conversation"
        aria-label="Toggle transcript"
        title="Toggle transcript"
        onClick={togglePanel}
      >
        <PanelRight />
      </Button>
    </header>
  )
}

function MeetingStatus({ room }: { room: Room }): React.JSX.Element {
  const { label, icon: Icon }: Status = STATUS[room.status]
  const ended: boolean = room.status === 'ended'
  const joining: boolean = room.status === 'joining'
  const busy: boolean = room.status === 'thinking' || room.status === 'drawing'
  const message: string = ((joining || ended) && room.notice) || label
  return (
    <div className="flex shrink-0 items-center gap-3 text-sm text-muted-foreground">
      {!joining && (
        <span className="tabular flex items-center gap-1.5 font-mono text-xs">
          {!ended && <span className="size-2 rounded-full bg-live" />}
          {clock(meetingNow(room.segments))}
        </span>
      )}
      {room.agent === 'scripted' && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Badge variant="secondary" className="hidden sm:inline-flex">
              Replay
            </Badge>
          </TooltipTrigger>
          <TooltipContent>Recorded meeting with scripted Claude responses</TooltipContent>
        </Tooltip>
      )}
      <span
        role="status"
        title={message}
        className={cn('flex items-center gap-1.5', busy && 'text-claude', ended && 'text-success')}
      >
        <Icon className={cn('size-4', Icon === Loader2 && 'animate-spin')} />
        <span className="max-w-40 truncate max-md:sr-only xl:max-w-72">{message}</span>
      </span>
    </div>
  )
}

function MeetingMenu({ room, copyNotes }: { room: Room; copyNotes: () => void }): React.JSX.Element {
  function download(): void {
    const blob: Blob = new Blob([toMarkdown(room)], { type: 'text/markdown' })
    const link: HTMLAnchorElement = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `${room.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`
    link.click()
    URL.revokeObjectURL(link.href)
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="min-w-0 shrink px-1">
          <span className="truncate text-base font-semibold tracking-tight">{room.title}</span>
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Meeting notes</DropdownMenuLabel>
          <div className="px-2 pb-2 text-sm text-muted-foreground md:hidden">
            {room.agent === 'scripted' && 'Replay · '}
            {room.notice || STATUS[room.status].label}
            <p className="wrap-anywhere">{room.participants.join(', ')}</p>
          </div>
          <DropdownMenuItem onSelect={copyNotes}>
            <Copy /> Copy as Markdown
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={download}>
            <Download /> Download .md
          </DropdownMenuItem>
          {room.meetingUrl && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <a href={room.meetingUrl} target="_blank" rel="noreferrer">
                  <Link2 /> Open the call
                </a>
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
