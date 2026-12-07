import { z } from 'zod'
import { DiagramNodeKind, type ActivityTarget, type Note, type Room } from '@openroom/shared'

/**
 * Everything the slow loop can do to the board, in one place. The Mastra tools
 * (mastra/tools/board-tools.ts) and the scripted agent used for mock replays
 * both go through these ops, so a replay looks exactly like a live run.
 *
 * Each op mutates the room and returns a one-line description that shows up in
 * the transcript as Claude's activity ("Added Payment queue to the diagram").
 */

export type OpResult = { text: string; target: ActivityTarget; notes?: Note[] } | null
type Op<S extends z.ZodTypeAny> = {
  description: string
  input: S
  apply: (room: Room, input: z.infer<S>, nowMs: number) => OpResult
}
const op = <S extends z.ZodTypeAny>(o: Op<S>) => o

const kebab = z.string().regex(/^[a-z0-9-]+$/, 'kebab-case id')

export const boardOps = {
  set_topic: op({
    description:
      'Say what the meeting is discussing right now. Call it when the topic changes (a new title starts a new agenda item) or to refresh the one-line gist of the current topic.',
    input: z.object({
      title: z.string().describe('2–5 words, e.g. "Payments timeouts"'),
      gist: z.string().describe('One sentence, max ~20 words: where the conversation is on this topic right now'),
    }),
    apply: (room, { title, gist }, nowMs) => {
      const topics = room.board.topics
      const current = topics.at(-1)
      if (current && current.title.toLowerCase() === title.toLowerCase()) {
        if (current.gist === gist) return null
        current.gist = gist
        return { text: `Updated the summary of “${title}”`, target: 'topic' }
      }
      topics.push({ id: `topic-${topics.length + 1}`, title, gist, startMs: nowMs })
      return { text: topics.length === 1 ? `Started the agenda with “${title}”` : `Moved on to “${title}”`, target: 'topic' }
    },
  }),

  upsert_node: op({
    description:
      'Add a node to the diagram, or update one. Ids are short kebab-case names of the thing ("payments-service"); reuse an id to edit that node.',
    input: z.object({
      id: kebab,
      label: z.string().describe('2–4 words, the words people used'),
      kind: DiagramNodeKind.describe(
        'step = a step in a process, service = a system/component, store = a database/queue/storage, person = a person or team, external = a third party, decision = a choice point, risk = a known problem',
      ),
      detail: z.string().optional().describe('Optional 2–6 words under the label, e.g. "40% of timeouts"'),
      segmentIds: z.array(z.string()).describe('Transcript segment ids that support this node'),
    }),
    apply: (room, node) => {
      const nodes = room.board.diagram.nodes
      const i = nodes.findIndex(n => n.id === node.id)
      if (i === -1) {
        nodes.push(node)
        return { text: `Added ${node.label} to the diagram`, target: 'diagram' }
      }
      const before = nodes[i]
      nodes[i] = { ...before, ...node }
      if (before.label !== node.label) return { text: `Renamed ${before.label} to ${node.label}`, target: 'diagram' }
      if (before.kind !== node.kind && node.kind === 'risk') return { text: `Flagged ${node.label} as a risk`, target: 'diagram' }
      return { text: `Updated ${node.label}`, target: 'diagram' }
    },
  }),

  connect: op({
    description: 'Draw an arrow between two diagram nodes. The same from/to pair again updates its label.',
    input: z.object({
      from: z.string(),
      to: z.string(),
      label: z.string().optional().describe('1–2 words, e.g. "calls", "enqueue", "then"'),
    }),
    apply: (room, { from, to, label }) => {
      const { nodes, edges } = room.board.diagram
      const a = nodes.find(n => n.id === from)
      const b = nodes.find(n => n.id === to)
      if (!a || !b) throw new Error(`connect: unknown node ${!a ? from : to}`)
      const id = `${from}->${to}`
      const existing = edges.find(e => e.id === id)
      if (existing) {
        if (existing.label === label) return null
        existing.label = label
        return { text: `Relabelled ${a.label} → ${b.label}`, target: 'diagram' }
      }
      edges.push({ id, from, to, label })
      return { text: `Connected ${a.label} → ${b.label}`, target: 'diagram' }
    },
  }),

  disconnect: op({
    description: 'Remove the arrow between two diagram nodes (e.g. when a new step goes in between).',
    input: z.object({ from: z.string(), to: z.string() }),
    apply: (room, { from, to }) => {
      const d = room.board.diagram
      const before = d.edges.length
      d.edges = d.edges.filter(e => e.id !== `${from}->${to}`)
      if (before === d.edges.length) return null
      const label = (id: string) => d.nodes.find(n => n.id === id)?.label ?? id
      return { text: `Removed the arrow ${label(from)} → ${label(to)}`, target: 'diagram' }
    },
  }),

  remove_node: op({
    description: 'Remove a diagram node (and its arrows) that was rejected or is no longer relevant.',
    input: z.object({ id: z.string() }),
    apply: (room, { id }) => {
      const d = room.board.diagram
      const node = d.nodes.find(n => n.id === id)
      if (!node) return null
      d.nodes = d.nodes.filter(n => n.id !== id)
      d.edges = d.edges.filter(e => e.from !== id && e.to !== id)
      return { text: `Removed ${node.label} from the diagram`, target: 'diagram' }
    },
  }),

  set_diagram_title: op({
    description: 'Name the diagram (3–6 words), e.g. "New checkout flow".',
    input: z.object({ title: z.string() }),
    apply: (room, { title }) => {
      if (room.board.diagram.title === title) return null
      room.board.diagram.title = title
      return { text: `Titled the diagram “${title}”`, target: 'diagram' }
    },
  }),

  set_comparison: op({
    description:
      'Create or update a side-by-side comparison when people weigh options against each other. One row per criterion they mentioned, one cell per option. Mark chosen once the group decides.',
    input: z.object({
      id: kebab.describe('e.g. "queue-vs-direct"'),
      title: z.string().describe('3–6 words, e.g. "How checkout talks to payments"'),
      options: z.array(z.object({ label: z.string(), chosen: z.boolean().default(false) })).min(2).max(4),
      rows: z
        .array(z.object({ criterion: z.string(), cells: z.array(z.string().describe('2–6 words')) }))
        .max(6),
      segmentIds: z.array(z.string()),
    }),
    apply: (room, cmp) => {
      const list = room.board.comparisons
      const i = list.findIndex(c => c.id === cmp.id)
      const chosen = cmp.options.find(o => o.chosen)
      if (i === -1) {
        list.push(cmp)
        return { text: `Started comparing ${cmp.options.map(o => o.label).join(' vs ')}`, target: 'comparison' }
      }
      const wasChosen = list[i].options.find(o => o.chosen)
      list[i] = cmp
      if (chosen && chosen.label !== wasChosen?.label) return { text: `Marked ${chosen.label} as the choice`, target: 'comparison' }
      return { text: `Updated the comparison “${cmp.title}”`, target: 'comparison' }
    },
  }),

  remove_comparison: op({
    description: 'Remove a comparison that is no longer relevant.',
    input: z.object({ id: z.string() }),
    apply: (room, { id }) => {
      const before = room.board.comparisons.length
      room.board.comparisons = room.board.comparisons.filter(c => c.id !== id)
      return before === room.board.comparisons.length ? null : { text: 'Removed a comparison', target: 'comparison' }
    },
  }),

  add_milestone: op({
    description:
      'Put a date or deadline that was mentioned on the timeline (launches, reviews, due dates, "by Thursday"). Reuse the id to update it.',
    input: z.object({
      id: kebab,
      date: z.string().describe('As people said it, short: "Dec 8", "Thursday", "end of Q1"'),
      order: z.number().describe('Sort key yyyymmdd; best guess for relative dates'),
      text: z.string().describe('What happens then, 2–6 words'),
      owner: z.string().optional(),
      segmentId: z.string(),
    }),
    apply: (room, m) => {
      const list = room.board.milestones
      const i = list.findIndex(x => x.id === m.id)
      if (i === -1) list.push(m)
      else list[i] = m
      list.sort((a, b) => a.order - b.order)
      return { text: `${i === -1 ? 'Added' : 'Moved'} ${m.date}: ${m.text} on the timeline`, target: 'timeline' }
    },
  }),

  remove_milestone: op({
    description: 'Remove a milestone that was cancelled or wrong.',
    input: z.object({ id: z.string() }),
    apply: (room, { id }) => {
      const before = room.board.milestones.length
      room.board.milestones = room.board.milestones.filter(m => m.id !== id)
      return before === room.board.milestones.length ? null : { text: 'Removed a milestone', target: 'timeline' }
    },
  }),

  resolve_question: op({
    description: 'Mark an open question as answered when someone in the call answered it.',
    input: z.object({
      noteId: z.string().describe('id of the open question note'),
      answer: z.string().describe('The answer, max ~12 words'),
      segmentId: z.string().describe('Segment where it was answered'),
    }),
    apply: (room, { noteId, answer, segmentId }) => {
      const note = room.notes.find(n => n.id === noteId && n.kind === 'question')
      if (!note) throw new Error(`resolve_question: no open question ${noteId}`)
      note.answer = { text: answer, segmentId }
      return { text: 'Marked a question as answered', target: 'notes', notes: [note] }
    },
  }),
} as const

export type BoardOpName = keyof typeof boardOps
export type BoardOpInput<N extends BoardOpName> = z.infer<(typeof boardOps)[N]['input']>
