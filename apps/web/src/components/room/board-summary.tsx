import { ChevronDown, List, Palette } from 'lucide-react'
import type { Note, Topic } from '@openroom/shared'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { noteLine } from '@/lib/format'
import { useFocus } from './focus'
import { outcomes } from './meeting-notes'

export const PAPER: Record<Note['kind'], string> = {
  idea: '#ffe695',
  decision: '#bcebd7',
  action: '#c4e1ff',
  question: '#ded1ff',
  number: '#ebe7df',
}

/**
 * The agenda (the topic being discussed now on the button), then decisions /
 * actions / open questions as counts you can open. `notes` skips deleted stickies.
 */
export function BoardSummary({ topics, current, notes }: { topics: Topic[]; current?: string; notes: Note[] }) {
  const { revealOnBoard } = useFocus()
  const latest = topics.find(t => t.id === current) ?? topics.at(-1)
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1 max-sm:overflow-x-auto">
      {latest && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="max-sm:px-1 sm:min-w-0 sm:shrink" aria-label="Agenda">
              <List />
              <span className="hidden truncate sm:inline">{latest.title}</span>
              <ChevronDown className="max-sm:hidden" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-96 w-80 overflow-y-auto">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Agenda</DropdownMenuLabel>
              {topics.map(t => (
                <div key={t.id} className="px-2 py-2 text-sm wrap-anywhere">
                  <p className="font-medium">{t.title}</p>
                  <p className="text-muted-foreground">{t.gist}</p>
                </div>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <span className="flex-1" />
      {outcomes(notes).map(({ label, items, icon: Icon }) =>
        !items.length ? null : (
          <DropdownMenu key={label}>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" aria-label={`${label} (${items.length})`} className="max-sm:px-1">
                <Icon className="text-primary" />
                {items.length}
                <span className="hidden xl:inline">
                  {items.length === 1 ? label.toLowerCase().slice(0, -1) : label.toLowerCase()}
                </span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-80 w-80">
              <DropdownMenuGroup>
                <DropdownMenuLabel>{label}</DropdownMenuLabel>
                {items.map(n => (
                  <DropdownMenuItem key={n.id} onSelect={() => revealOnBoard({ refs: [n.id] })}>
                    {noteLine(n)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon" variant="ghost" aria-label="Sticky note colors" title="Sticky note colors">
            <Palette />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Sticky notes</DropdownMenuLabel>
            {Object.entries(PAPER).map(([label, color]) => (
              <div key={label} className="flex items-center gap-2 px-2 py-1 text-sm capitalize">
                <span className="size-4 rounded-sm" style={{ background: color }} />
                {label}
              </div>
            ))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
