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

export type OpResult = { text: string; target: ActivityTarget; refs?: string[]; notes?: Note[] } | null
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
      'Say what the meeting is discussing right now; it shows as "Now discussing" at the top of the board. A new title starts a new agenda item and a new column of stickies, so change the title only when the conversation has really moved on. Keep the title and refresh the gist as the discussion of the topic progresses.',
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

  group_notes: op({
    description:
      'Sort sticky notes into labelled columns inside a titled frame. Use it when someone asks to sort, rank, group or cluster stickies, or when a brainstorm has produced 5 or more ideas that clearly fall into groups. Use only note ids from the notes list, each in one column only. Reuse a cluster id to re-sort it. A note can only be in one cluster, so sorting it here takes it out of any other.',
    input: z.object({
      id: kebab.describe('e.g. "launch-risks"'),
      title: z.string().describe('3–6 words, e.g. "Launch risks, easiest first"'),
      columns: z
        .array(z.object({ label: z.string().describe('1–3 words'), noteIds: z.array(z.string()) }))
        .min(1)
        .max(5),
    }),
    apply: (room, cluster) => {
      // check everything before changing anything, so "Sorted…" is only ever said when it's true
      const onBoard = new Set(room.notes.filter(note => !note.dismissed).map(note => note.id))
      const ids = cluster.columns.flatMap(column => column.noteIds)
      const unknown = [...new Set(ids.filter(id => !onBoard.has(id)))]
      if (unknown.length) {
        throw new Error(`group_notes: ${unknown.join(', ')} ${unknown.length === 1 ? 'is' : 'are'} not on the board (unknown or deleted). Use ids from the notes list.`)
      }
      const twice = ids.filter((id, i) => ids.indexOf(id) !== i)
      if (twice.length) throw new Error(`group_notes: ${[...new Set(twice)].join(', ')} appear in more than one column. Put each note in one column.`)
      const placed = new Set(ids)
      if (!placed.size) throw new Error('group_notes: every column is empty. Put at least one note id in a column.')
      // a note lives in one cluster: take it out of the others
      const others = room.board.clusters
        .filter(other => other.id !== cluster.id)
        .map(other => ({ ...other, columns: other.columns.map(col => ({ ...col, noteIds: col.noteIds.filter(id => !placed.has(id)) })) }))
        .filter(other => other.columns.some(col => col.noteIds.length))
      const existed = room.board.clusters.some(other => other.id === cluster.id)
      room.board.clusters = [...others, cluster]
      return {
        text: `${existed ? 'Re-sorted' : 'Sorted'} ${placed.size} notes into ${cluster.columns.map(column => column.label).join(' · ')}`,
        target: 'cluster',
        refs: [cluster.id],
      }
    },
  }),

  remove_cluster: op({
    description: 'Put the notes of a cluster back in the main notes frame, when the sorting is no longer useful.',
    input: z.object({ id: z.string().describe('id of an existing cluster') }),
    apply: (room, { id }) => {
      const before = room.board.clusters.length
      room.board.clusters = room.board.clusters.filter(cluster => cluster.id !== id)
      return before === room.board.clusters.length ? null : { text: 'Put the sorted notes back', target: 'cluster', refs: [id] }
    },
  }),

  upsert_node: op({
    description:
      'Add a node to the meeting\'s one diagram, or update one. Draw a diagram when people talk about how something works or flows: systems and how they talk, the steps of a process, who hands off to whom; most meetings need none. Positions are laid out automatically (steps flow left to right), so only say what the node is. Each box is 200×84 px, about 22 characters per line, so a label longer than the limits below spills out of its box. Ids are short kebab-case names of the thing ("payments-service"); reuse an id to edit that node.',
    input: z.object({
      id: kebab,
      label: z.string().describe('2–4 words, the words people used; must fit on one line of the box'),
      kind: DiagramNodeKind.describe(
        'step = a step in a process, service = a system/component, store = a database/queue/storage, person = a person or team, external = a third party, decision = a choice point, risk = a known problem',
      ),
      detail: z.string().optional().describe('Optional 2–6 words under the label, e.g. "40% of timeouts"; one line'),
      segmentIds: z.array(z.string()).describe('Transcript segment ids that support this node'),
    }),
    apply: (room, node) => {
      const nodes = room.board.diagram.nodes
      const i = nodes.findIndex(existing => existing.id === node.id)
      if (i === -1) {
        nodes.push(node)
        return { text: `Added ${node.label} to the diagram`, target: 'diagram', refs: [node.id] }
      }
      const before = nodes[i]
      nodes[i] = { ...before, ...node }
      if (before.label !== node.label) return { text: `Renamed ${before.label} to ${node.label}`, target: 'diagram', refs: [node.id] }
      if (before.kind !== node.kind && node.kind === 'risk') return { text: `Flagged ${node.label} as a risk`, target: 'diagram', refs: [node.id] }
      return { text: `Updated ${node.label}`, target: 'diagram', refs: [node.id] }
    },
  }),

  connect: op({
    description:
      'Draw an arrow between two different existing diagram nodes (add them with upsert_node first; an unknown id is an error). The same from/to pair again updates its label.',
    input: z.object({
      from: z.string().describe('id of the node the arrow starts at'),
      to: z.string().describe('id of the node the arrow points to'),
      label: z.string().optional().describe('1–2 words, e.g. "calls", "enqueue", "then"'),
    }),
    apply: (room, { from, to, label }) => {
      const { nodes, edges } = room.board.diagram
      if (from === to) throw new Error(`connect: an arrow needs two different nodes, but from and to are both "${from}"`)
      const start = nodes.find(node => node.id === from)
      const end = nodes.find(node => node.id === to)
      if (!start || !end) throw new Error(`connect: unknown node ${!start ? from : to}`)
      const id = `${from}->${to}`
      const existing = edges.find(edge => edge.id === id)
      if (existing) {
        if (existing.label === label) return null
        existing.label = label
        return { text: `Relabelled ${start.label} → ${end.label}`, target: 'diagram', refs: [from, to] }
      }
      edges.push({ id, from, to, label })
      return { text: `Connected ${start.label} → ${end.label}`, target: 'diagram', refs: [from, to] }
    },
  }),

  disconnect: op({
    description: 'Remove the arrow between two diagram nodes (e.g. when a new step goes in between).',
    input: z.object({ from: z.string().describe('node id'), to: z.string().describe('node id') }),
    apply: (room, { from, to }) => {
      const diagram = room.board.diagram
      const before = diagram.edges.length
      diagram.edges = diagram.edges.filter(edge => edge.id !== `${from}->${to}`)
      if (before === diagram.edges.length) return null
      const label = (id: string) => diagram.nodes.find(node => node.id === id)?.label ?? id
      return { text: `Removed the arrow ${label(from)} → ${label(to)}`, target: 'diagram', refs: [from, to] }
    },
  }),

  remove_node: op({
    description: 'Remove a diagram node (and its arrows) that was rejected or is no longer relevant.',
    input: z.object({ id: z.string().describe('id of an existing node') }),
    apply: (room, { id }) => {
      const diagram = room.board.diagram
      const node = diagram.nodes.find(existing => existing.id === id)
      if (!node) return null
      diagram.nodes = diagram.nodes.filter(existing => existing.id !== id)
      diagram.edges = diagram.edges.filter(edge => edge.from !== id && edge.to !== id)
      return { text: `Removed ${node.label} from the diagram`, target: 'diagram' }
    },
  }),

  set_diagram_title: op({
    description: 'Name the diagram (3–6 words), e.g. "New checkout flow".',
    input: z.object({ title: z.string().describe('3–6 words, in the language people speak') }),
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
      options: z
        .array(z.object({ label: z.string().describe('1–3 words'), chosen: z.boolean().default(false) }))
        .min(2)
        .max(4),
      rows: z
        .array(
          z.object({
            criterion: z.string().describe('1–3 words'),
            cells: z.array(z.string().describe('2–6 words')).describe('exactly one per option, in the same order as options'),
          }),
        )
        .max(6),
      segmentIds: z.array(z.string()).describe('Transcript segment ids that support this comparison'),
    }).superRefine((cmp, ctx) => {
      // the board draws one column per option: an extra cell would land outside the frame
      cmp.rows.forEach((row, i) => {
        if (row.cells.length === cmp.options.length) return
        ctx.addIssue({
          code: 'custom',
          path: ['rows', i, 'cells'],
          message: `Row "${row.criterion}" has ${row.cells.length} cells but there are ${cmp.options.length} options (${cmp.options.map(option => option.label).join(', ')}). Give exactly one cell per option, in the same order.`,
        })
      })
    }),
    apply: (room, cmp) => {
      const list = room.board.comparisons
      const i = list.findIndex(existing => existing.id === cmp.id)
      const chosen = cmp.options.find(option => option.chosen)
      if (i === -1) {
        list.push(cmp)
        return { text: `Started comparing ${cmp.options.map(option => option.label).join(' vs ')}`, target: 'comparison', refs: [cmp.id] }
      }
      const wasChosen = list[i].options.find(option => option.chosen)
      list[i] = cmp
      if (chosen && chosen.label !== wasChosen?.label) return { text: `Marked ${chosen.label} as the choice`, target: 'comparison', refs: [cmp.id] }
      return { text: `Updated the comparison “${cmp.title}”`, target: 'comparison', refs: [cmp.id] }
    },
  }),

  remove_comparison: op({
    description: 'Remove a comparison that is no longer relevant.',
    input: z.object({ id: z.string().describe('id of an existing comparison') }),
    apply: (room, { id }) => {
      const before = room.board.comparisons.length
      room.board.comparisons = room.board.comparisons.filter(comparison => comparison.id !== id)
      return before === room.board.comparisons.length ? null : { text: 'Removed a comparison', target: 'comparison' }
    },
  }),

  add_milestone: op({
    description:
      'Put a date or deadline that was mentioned on the timeline (launches, reviews, due dates, "by Thursday"). Reuse the id to update it.',
    input: z.object({
      id: kebab,
      date: z.string().describe('As people said it, short: "Dec 8", "Thursday", "end of Q1"'),
      order: z.number().describe('Sort key yyyymmdd; work out relative dates ("Thursday") from today\'s date in the request'),
      text: z.string().describe('What happens then, 2–6 words'),
      owner: z.string().optional().describe('Who it\'s on, if someone was named'),
      segmentId: z.string().describe('Transcript segment id where the date was mentioned'),
    }),
    apply: (room, milestone) => {
      const list = room.board.milestones
      const i = list.findIndex(existing => existing.id === milestone.id)
      if (i === -1) list.push(milestone)
      else list[i] = milestone
      list.sort((a, b) => a.order - b.order)
      return { text: `${i === -1 ? 'Added' : 'Moved'} ${milestone.date}: ${milestone.text} on the timeline`, target: 'timeline', refs: [milestone.id] }
    },
  }),

  remove_milestone: op({
    description: 'Remove a milestone that was cancelled or wrong.',
    input: z.object({ id: z.string().describe('id of an existing milestone') }),
    apply: (room, { id }) => {
      const before = room.board.milestones.length
      room.board.milestones = room.board.milestones.filter(milestone => milestone.id !== id)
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
      const note = room.notes.find(n => n.id === noteId && n.kind === 'question' && !n.dismissed)
      if (!note) throw new Error(`resolve_question: no open question ${noteId} on the board`)
      note.answer = { text: answer, segmentId }
      return { text: 'Marked a question as answered', target: 'notes', refs: [note.id], notes: [note] }
    },
  }),
} as const

export type BoardOpName = keyof typeof boardOps
export type BoardOpInput<N extends BoardOpName> = z.infer<(typeof boardOps)[N]['input']>
