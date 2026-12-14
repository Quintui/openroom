'use client'

import { useState } from 'react'
import { Check, ChevronsUpDown, Copy, Download, Link2, Loader2, PenLine, Radio } from 'lucide-react'
import type { Room } from '@openroom/shared'
import { Avatar, AvatarFallback, AvatarGroup } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { clock, initials, meetingNow, toMarkdown } from '@/lib/format'
import { cn } from '@/lib/utils'

const STATUS = {
  joining: { label: 'Joining the call', icon: Loader2, spin: true },
  listening: { label: 'Listening', icon: Radio, spin: false },
  thinking: { label: 'Thinking', icon: Loader2, spin: true },
  drawing: { label: 'Drawing', icon: PenLine, spin: false },
  ended: { label: 'Meeting ended', icon: Check, spin: false },
} as const

export function RoomHeader({ room }: { room: Room }) {
  const [copied, setCopied] = useState<string | null>(null)
  const status = STATUS[room.status]
  const live = room.status !== 'ended' && room.status !== 'joining'
  const busy = room.status === 'thinking' || room.status === 'drawing'

  const copy = async (what: string, text: string) => {
    await navigator.clipboard.writeText(text)
    setCopied(what)
    setTimeout(() => setCopied(null), 1800)
  }

  const download = () => {
    const blob = new Blob([toMarkdown(room)], { type: 'text/markdown' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${room.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <header className="flex h-12 shrink-0 items-center gap-1.5 border-b bg-background px-3">
      <a href="/" className="flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-muted" aria-label="openroom home">
        <Logo />
      </a>
      <span className="text-lg font-light text-border">/</span>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="gap-1.5 px-2 font-medium">
            {room.title}
            <ChevronsUpDown className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-60">
          <DropdownMenuLabel className="text-xs text-muted-foreground">Meeting notes</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => void copy('md', toMarkdown(room))}>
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
        </DropdownMenuContent>
      </DropdownMenu>

      {live && (
        <Badge variant="outline" className="gap-1.5 rounded-full font-mono font-normal tabular text-muted-foreground">
          <span className="relative flex size-1.5">
            <span className="absolute inset-0 animate-ping rounded-full bg-live opacity-60" />
            <span className="relative size-1.5 rounded-full bg-live" />
          </span>
          {clock(meetingNow(room.segments))}
        </Badge>
      )}
      {room.agent === 'scripted' && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Badge variant="secondary" className="cursor-default rounded-full font-normal text-muted-foreground">
              Replay
            </Badge>
          </TooltipTrigger>
          <TooltipContent className="max-w-[260px]">
            A recorded call with a recorded agent run, so it works without an API key and looks the same every time.
          </TooltipContent>
        </Tooltip>
      )}

      <div className="ml-auto flex items-center gap-3">
        <span
          className={cn(
            'flex items-center gap-1.5 text-sm',
            busy ? 'text-claude' : room.status === 'ended' ? 'text-success' : 'text-muted-foreground',
          )}
        >
          <status.icon className={cn('size-3.5', status.spin && 'animate-spin')} />
          {room.notice && (room.status === 'joining' || room.status === 'ended') ? room.notice : status.label}
        </span>

        {room.participants.length > 0 && (
          <AvatarGroup>
            {room.participants.map(p => (
              <Tooltip key={p}>
                <TooltipTrigger asChild>
                  <Avatar size="sm" className="ring-2 ring-background">
                    <AvatarFallback className="text-[11px] font-medium">{initials(p)}</AvatarFallback>
                  </Avatar>
                </TooltipTrigger>
                <TooltipContent>{p}</TooltipContent>
              </Tooltip>
            ))}
          </AvatarGroup>
        )}

        <Button variant="outline" className="shadow-xs" onClick={() => void copy('link', location.href)}>
          {copied === 'link' ? <Check className="text-success" /> : <Link2 />}
          {copied === 'link' ? 'Copied' : copied === 'md' ? 'Notes copied' : 'Share'}
        </Button>
      </div>
    </header>
  )
}

/** A black tile with a board line and Claude's dot. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn('size-6', className)} aria-hidden>
      <rect width="24" height="24" rx="6" fill="var(--primary)" />
      <path
        d="M6.5 14.5 L10 11 L12.5 13 L17 8.5"
        fill="none"
        stroke="var(--primary-foreground)"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="17.5" cy="16.5" r="2" fill="var(--claude)" />
    </svg>
  )
}
