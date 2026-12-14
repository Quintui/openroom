import { ChevronDown, List, Palette } from 'lucide-react'
import type { Note, Room, Topic } from '@openroom/shared'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useFocus } from './focus'
import { outcomes } from './meeting-notes'

export const PAPER: Record<Note['kind'], string> = {
  idea: '#ffe695',
  decision: '#bcebd7',
  action: '#c4e1ff',
  question: '#ded1ff',
  number: '#e5e5f1',
}

export function BoardSummary({ room }: { room: Room }): React.JSX.Element {
  const { revealOnBoard }: ReturnType<typeof useFocus> = useFocus()
  const topics: Topic[] = room.board.topics
  const latest: Topic | undefined = topics.at(-1)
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
              {topics.map((t: Topic): React.JSX.Element => (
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
      {outcomes(room.notes).map(
        ({ label, items, icon: Icon }: ReturnType<typeof outcomes>[number]): React.JSX.Element | null =>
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
                  {items.map((n: Note): React.JSX.Element => (
                    <DropdownMenuItem key={n.id} onSelect={(): void => revealOnBoard({ refs: [n.id] })}>
                      {[n.text, n.owner, n.due].filter(Boolean).join(' · ')}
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
            {Object.entries(PAPER).map(([label, color]: [string, string]): React.JSX.Element => (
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
