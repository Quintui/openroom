import type { Note, Room, Topic } from '@openroom/shared'
import { ArrowUpRight, CircleCheck, CircleHelp, ListTodo, type LucideIcon } from 'lucide-react'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { clock } from '@/lib/format'
import { useFocus } from './focus'

type Outcome = { label: string; icon: LucideIcon; items: Note[] }

export function outcomes(notes: Note[]): Outcome[] {
  return [
    { label: 'Decisions', icon: CircleCheck, items: notes.filter((n: Note): boolean => n.kind === 'decision') },
    { label: 'Action items', icon: ListTodo, items: notes.filter((n: Note): boolean => n.kind === 'action') },
    {
      label: 'Open questions',
      icon: CircleHelp,
      items: notes.filter((n: Note): boolean => n.kind === 'question' && !n.answer),
    },
  ]
}

export function MeetingNotes({ room }: { room: Room }): React.JSX.Element {
  const { revealOnBoard }: ReturnType<typeof useFocus> = useFocus()
  const groups: Outcome[] = outcomes(room.notes)
  const topics: Topic[] = room.board.topics
  return (
    <article className="mx-auto max-w-3xl px-6 py-10 wrap-anywhere sm:px-12 sm:py-14">
      <h1 className="font-serif text-4xl tracking-tight">{room.title}</h1>
      <p className="mt-2 text-muted-foreground">
        {new Date(room.createdAt).toLocaleDateString(undefined, { dateStyle: 'long' })}
        {room.participants.length > 0 && ` · ${room.participants.join(', ')}`}
      </p>
      {topics.length > 0 && (
        <section className="mt-9">
          <h2 className="mb-4 font-serif text-2xl">Summary</h2>
          <ol className="flex flex-col gap-4">
            {topics.map((topic: Topic): React.JSX.Element => (
              <li key={topic.id} className="flex items-baseline gap-4">
                <span className="w-12 shrink-0 font-mono text-xs text-muted-foreground">{clock(topic.startMs)}</span>
                <div>
                  <h3 className="font-semibold">{topic.title}</h3>
                  <p className="mt-1 text-base leading-7">{topic.gist}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
      {!topics.length && !groups.some((g: Outcome): boolean => g.items.length > 0) && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{room.status === 'ended' ? 'No meeting notes' : 'Listening for the first topic…'}</EmptyTitle>
            <EmptyDescription>Summaries and outcomes appear here as Claude updates the board.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {groups.map(({ label, items }: Outcome): React.JSX.Element | null =>
        !items.length ? null : (
          <section className="mt-8 border-t pt-6" key={label}>
            <h2 className="mb-3 font-serif text-2xl">{label}</h2>
            <ul>
              {items.map((n: Note): React.JSX.Element => (
                <li key={n.id}>
                  <button
                    className="flex w-full items-baseline gap-3 rounded-lg px-2 py-2 text-left text-base hover:bg-paper"
                    onClick={(): void => revealOnBoard({ refs: [n.id] })}
                  >
                    <ArrowUpRight className="size-4 shrink-0 text-primary" />
                    <span>
                      {n.text}
                      <span className="text-muted-foreground">
                        {n.owner && ` · ${n.owner}`}
                        {n.due && ` · ${n.due}`}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ),
      )}
    </article>
  )
}
