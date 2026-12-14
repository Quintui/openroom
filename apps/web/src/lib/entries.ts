import type { Activity, Suggestion, TranscriptSegment } from '@openroom/shared'

/** One row in the transcript: a speaker's turn, a run of Claude's board changes, or something the teammate said. */
export type Entry =
  | { kind: 'turn'; id: string; speaker: string; startMs: number; segments: TranscriptSegment[] }
  | { kind: 'activity'; id: string; items: Activity[] }
  | { kind: 'suggestion'; id: string; suggestion: Suggestion }

type ClaudeEvent = { atMs: number } & ({ activity: Activity } | { suggestion: Suggestion })

/**
 * Segments grouped into speaker turns, with Claude slotted in where it
 * happened: board updates (grouped per run) and what it said as a teammate.
 * Cheap to rebuild; the rows (transcript-panel.tsx) skip re-rendering when their part didn't change.
 */
export function buildEntries(segments: TranscriptSegment[], activity: Activity[], suggestions: Suggestion[]) {
  const entries: Entry[] = []
  const events: ClaudeEvent[] = [
    ...activity.map(a => ({ atMs: a.atMs, activity: a })),
    ...suggestions.map(s => ({ atMs: s.atMs, suggestion: s })),
  ].sort((x, y) => x.atMs - y.atMs)
  let a = 0
  function pushActivity(until: number) {
    let items: Activity[] = []
    function flush() {
      if (items.length) entries.push({ kind: 'activity', id: `act-${items[0].id}`, items })
      items = []
    }
    while (a < events.length && events[a].atMs <= until) {
      const e = events[a++]
      if ('activity' in e) items.push(e.activity)
      else {
        flush()
        entries.push({ kind: 'suggestion', id: `sug-${e.suggestion.id}`, suggestion: e.suggestion })
      }
    }
    flush()
  }
  for (const s of segments) {
    if (!s.final && !s.text) continue // a live draft that was replaced
    pushActivity(s.startMs)
    const last = entries.at(-1)
    if (last?.kind === 'turn' && last.speaker === s.speaker) last.segments.push(s)
    else entries.push({ kind: 'turn', id: s.id, speaker: s.speaker, startMs: s.startMs, segments: [s] })
  }
  pushActivity(Infinity)
  return entries
}
