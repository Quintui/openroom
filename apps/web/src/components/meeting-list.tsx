'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import type { RoomSummary } from '@openroom/shared'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { AGENT_URL } from '@/lib/use-room'
import { duration } from '@/lib/format'

/** Past and live meetings, newest first. Each opens its saved board. */
export function MeetingList({ onLoaded }: { onLoaded?: (count: number) => void }) {
  const [meetings, setMeetings] = useState<RoomSummary[] | null>(null)

  useEffect(() => {
    fetch(`${AGENT_URL}/rooms`)
      .then(r => (r.ok ? r.json() : []))
      .then((list: RoomSummary[]) => {
        setMeetings(list)
        onLoaded?.(list.length)
      })
      .catch(() => setMeetings([]))
  }, [onLoaded])

  if (!meetings?.length) return null

  async function remove(id: string) {
    const res = await fetch(`${AGENT_URL}/rooms/${id}`, { method: 'DELETE' })
    if (res.ok) setMeetings(m => m?.filter(x => x.id !== id) ?? null)
  }

  return (
    <section className="relative z-10 mx-auto w-full max-w-3xl px-6 pb-16">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="text-sm font-medium">Meetings</h2>
        <span className="tabular text-xs text-muted-foreground">{meetings.length}</span>
      </div>
      <ul className="space-y-2">
        {meetings.map(m => (
          <MeetingRow key={m.id} meeting={m} onDelete={() => void remove(m.id)} />
        ))}
      </ul>
    </section>
  )
}

function MeetingRow({ meeting: m, onDelete }: { meeting: RoomSummary; onDelete: () => void }) {
  const [confirm, setConfirm] = useState(false)
  const live = m.status !== 'ended'
  // real calls are all "Team meeting": the first topic says more
  const title = m.title === 'Team meeting' && m.topics[0] ? m.topics[0] : m.title
  const rest = m.topics.filter(t => t !== title)
  const counts = [
    m.decisions && `${m.decisions} ${m.decisions === 1 ? 'decision' : 'decisions'}`,
    m.actions && `${m.actions} ${m.actions === 1 ? 'action' : 'actions'}`,
    !m.decisions && !m.actions && `${m.notes} ${m.notes === 1 ? 'note' : 'notes'}`,
  ].filter(Boolean)

  return (
    <li className="group relative">
      <Link
        href={`/r/${m.id}`}
        className="flex items-center gap-4 rounded-lg border bg-background px-4 py-3 pr-12 transition-colors hover:border-foreground/20"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-[15px] font-medium">{title}</span>
            {live && (
              <Badge variant="outline" className="gap-1.5 rounded-full text-claude">
                <span className="size-1.5 animate-pulse rounded-full bg-claude" />
                Live
              </Badge>
            )}
            {m.source === 'mock' && (
              <Badge variant="outline" className="rounded-full font-normal text-muted-foreground">
                Demo
              </Badge>
            )}
          </div>
          <p className="mt-0.5 truncate text-sm text-muted-foreground">
            {[rest.join(' · '), counts.join(' · ')].filter(Boolean).join(' — ') || 'Nothing on the board yet'}
          </p>
        </div>
        <div className="shrink-0 text-right text-xs leading-5 text-muted-foreground">
          <div>{when(m.createdAt)}</div>
          <div className="tabular">
            {duration(m.durationMs)}
            {m.participants.length > 0 && ` · ${m.participants.length} ${m.participants.length === 1 ? 'person' : 'people'}`}
          </div>
        </div>
      </Link>
      {!live && (
        <Button
          variant={confirm ? 'destructive' : 'ghost'}
          size={confirm ? 'xs' : 'icon-sm'}
          className={`absolute top-1/2 right-2 -translate-y-1/2 transition-opacity ${confirm ? '' : 'text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100'}`}
          aria-label="Delete meeting"
          onClick={() => (confirm ? onDelete() : setConfirm(true))}
          onBlur={() => setConfirm(false)}
        >
          {confirm ? 'Delete' : <Trash2 />}
        </Button>
      )}
    </li>
  )
}

/** "Today 14:05", "Yesterday 09:30", "Dec 9" */
function when(ms: number) {
  const d = new Date(ms)
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((day(new Date()) - day(d)) / 86_400_000)
  if (diff === 0) return `Today ${time}`
  if (diff === 1) return `Yesterday ${time}`
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', ...(diff > 300 ? { year: 'numeric' } : {}) })
}
