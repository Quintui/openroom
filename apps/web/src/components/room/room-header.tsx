'use client'

import { useState } from 'react'
import { Check, ChevronDown, Copy, Download, Link2, Loader2, PenLine, Radio } from 'lucide-react'
import type { Room } from '@openroom/shared'
import { Avatar, AvatarFallback, AvatarGroup } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { clock, initials, meetingNow, toMarkdown } from '@/lib/format'
import { cn } from '@/lib/utils'

const STATUS = {
  joining: { label: 'Joining the call', icon: Loader2, spin: true },
  listening: { label: 'Listening', icon: Radio, spin: false },
  thinking: { label: 'Thinking', icon: Loader2, spin: true },
  drawing: { label: 'Updating the board', icon: PenLine, spin: false },
  ended: { label: 'Meeting ended', icon: Check, spin: false },
} as const

export function RoomHeader({ room }: { room: Room }) {
  const [copied, setCopied] = useState<string | null>(null)
  const status = STATUS[room.status]
  const live = room.status !== 'ended' && room.status !== 'joining'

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
    <header className="flex h-14 shrink-0 items-center gap-3 border-b bg-surface px-4">
      <a href="/" className="flex items-center gap-2 pr-1">
        <Logo />
        <span className="text-[15px] font-semibold tracking-[-0.02em]">openroom</span>
      </a>
      <Separator orientation="vertical" className="h-5!" />

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="h-8 gap-1.5 px-2 text-[15px] font-medium">
            {room.title}
            <ChevronDown className="text-ink-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          <DropdownMenuLabel className="eyebrow">Notes</DropdownMenuLabel>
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
        <span className="eyebrow tabular flex items-center gap-1.5 text-ink">
          <span className="size-2 rounded-full bg-bad" />
          Live {clock(meetingNow(room.segments))}
        </span>
      )}
      {room.agent === 'scripted' && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="eyebrow cursor-default rounded-md bg-fill px-1.5 py-0.5 text-ink-2">Replay</span>
          </TooltipTrigger>
          <TooltipContent className="max-w-[260px] text-[13px]">
            A recorded call with a recorded agent run, so it works without an API key and looks the same every time.
          </TooltipContent>
        </Tooltip>
      )}

      <div className="ml-auto flex items-center gap-4">
        <span className={cn('flex items-center gap-1.5 text-[14px]', room.status === 'ended' ? 'text-good' : 'text-ink-2')}>
          <status.icon className={cn('size-4', status.spin && 'animate-spin', room.status === 'drawing' && 'text-brand')} />
          {status.label}
        </span>

        {room.participants.length > 0 && (
          <AvatarGroup>
            {room.participants.map(p => (
              <Tooltip key={p}>
                <TooltipTrigger asChild>
                  <Avatar size="sm" className="ring-2 ring-surface">
                    <AvatarFallback className="bg-surface-2 text-[13px] font-medium text-ink">{initials(p)}</AvatarFallback>
                  </Avatar>
                </TooltipTrigger>
                <TooltipContent className="text-[13px]">{p}</TooltipContent>
              </Tooltip>
            ))}
          </AvatarGroup>
        )}

        <Button variant="outline" size="sm" className="h-8 gap-1.5 border-line-2 bg-surface text-[14px]" onClick={() => void copy('link', location.href)}>
          {copied === 'link' ? <Check className="text-good" /> : <Link2 />}
          {copied === 'link' ? 'Copied' : copied === 'md' ? 'Notes copied' : 'Copy board link'}
        </Button>
      </div>
    </header>
  )
}

/** A small board with a live dot. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={cn('size-5', className)} aria-hidden>
      <rect x="1.5" y="3" width="17" height="12" rx="3" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M5 11.5 L8 8.5 L10.5 10.5 L14.5 6.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="16" cy="16.5" r="2.5" fill="var(--b-accent-bright)" />
    </svg>
  )
}
