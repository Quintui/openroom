import type { Note, Room, TranscriptSegment } from '@openroom/shared'

/** 83_000 → "1:23" */
export function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/** 140_000 → "2 min", 40_000 → "<1 min" */
export function duration(ms: number) {
  const min = Math.round(ms / 60_000)
  return min < 1 ? '<1 min' : `${min} min`
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .map(p => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

/** Meeting time now: where the transcript has got to. */
export const meetingNow = (segments: TranscriptSegment[]) => {
  const last = segments.at(-1)
  return last ? last.startMs + 1 : 0
}

/** Consecutive segments by one speaker, shown as one turn. */
export type Turn = { id: string; speaker: string; startMs: number; segments: TranscriptSegment[] }
export function toTurns(segments: TranscriptSegment[]): Turn[] {
  const turns: Turn[] = []
  for (const s of segments) {
    const last = turns.at(-1)
    if (last && last.speaker === s.speaker) last.segments.push(s)
    else turns.push({ id: s.id, speaker: s.speaker, startMs: s.startMs, segments: [s] })
  }
  return turns
}

export const NOTE_LABEL: Record<Note['kind'], string> = {
  idea: 'Idea',
  decision: 'Decision',
  action: 'Action',
  question: 'Question',
  number: 'Number',
}

/** The whole board as Markdown: paste it into Notion, Slack or an email after the call. */
export function toMarkdown(room: Room) {
  const { board, notes } = room
  const by = (k: Note['kind']) => notes.filter(n => n.kind === k)
  const lines = [`# ${room.title}`, '']
  if (board.topics.length) {
    lines.push('## Agenda', ...board.topics.map(t => `- **${t.title}**: ${t.gist}`), '')
  }
  for (const c of board.clusters) {
    const text = (id: string) => notes.find(n => n.id === id)?.text ?? ''
    lines.push(`## ${c.title}`, ...c.columns.flatMap(col => [`- **${col.label}**`, ...col.noteIds.map(id => `  - ${text(id)}`)]), '')
  }
  const clustered = new Set(board.clusters.flatMap(c => c.columns.flatMap(col => col.noteIds)))
  const loose = by('idea').filter(n => !clustered.has(n.id))
  if (loose.length) lines.push('## Ideas', ...loose.map(n => `- ${n.text}`), '')
  if (by('decision').length) lines.push('## Decisions', ...by('decision').map(n => `- ${n.text}`), '')
  if (by('action').length) {
    lines.push(
      '## Action items',
      ...by('action').map(n => `- [ ] ${n.text}${n.owner ? ` (${n.owner}${n.due ? `, ${n.due}` : ''})` : ''}`),
      '',
    )
  }
  if (by('question').length) {
    lines.push('## Questions', ...by('question').map(n => `- ${n.text}${n.answer ? ` → ${n.answer.text}` : ' (open)'}`), '')
  }
  for (const c of board.comparisons) {
    lines.push(`## ${c.title}`, '', `| | ${c.options.map(o => (o.chosen ? `**${o.label}** ✓` : o.label)).join(' | ')} |`)
    lines.push(`|---|${c.options.map(() => '---').join('|')}|`)
    for (const r of c.rows) lines.push(`| ${r.criterion} | ${r.cells.join(' | ')} |`)
    lines.push('')
  }
  if (board.milestones.length) {
    lines.push('## Timeline', ...board.milestones.map(m => `- **${m.date}**: ${m.text}${m.owner ? ` (${m.owner})` : ''}`), '')
  }
  if (by('number').length) lines.push('## Key numbers', ...by('number').map(n => `- **${n.value}** ${n.text}`), '')
  return lines.join('\n')
}
