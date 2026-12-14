import { describe, expect, it } from 'vitest'
import type { Room } from '@openroom/shared'
import { type BoardOpName, boardOps } from '../src/room/board-ops.ts'
import { makeRoom, note } from './helpers.ts'

/** Run one op the way the store does: parse the input, then apply it. */
function run<N extends BoardOpName>(room: Room, name: N, input: unknown, nowMs = 20_000) {
  const def = boardOps[name]
  const apply = def.apply as (room: Room, input: unknown, nowMs: number) => ReturnType<typeof def.apply>
  return apply(room, def.input.parse(input), nowMs)
}

const node = (id: string, label = id) => ({ id, label, kind: 'service', segmentIds: [] })

describe('set_topic', () => {
  it('starts the agenda at the segment it names', () => {
    const room = makeRoom()
    const res = run(room, 'set_topic', { id: 'launch', title: 'Launch', gist: 'Planning it', startSegmentId: 's1' })
    expect(res?.text).toBe('Started the agenda with “Launch”')
    expect(room.board.topics).toEqual([{ id: 'launch', title: 'Launch', gist: 'Planning it', startMs: 0, segmentId: 's1' }])
    expect(room.board.currentTopicId).toBe('launch')
  })

  it('without a segment, starts where the newest final line starts', () => {
    const room = makeRoom()
    run(room, 'set_topic', { title: 'Queue', gist: 'g' })
    expect(room.board.topics[0]).toMatchObject({ id: 'topic-1', startMs: 10_000 })
  })

  it('updates a topic by id instead of adding a near-duplicate', () => {
    const room = makeRoom()
    run(room, 'set_topic', { id: 'launch', title: 'Launch', gist: 'one', startSegmentId: 's1' })
    expect(run(room, 'set_topic', { id: 'launch', title: 'Launch', gist: 'two' })?.text).toBe('Updated the summary of “Launch”')
    expect(run(room, 'set_topic', { id: 'launch', title: 'Launch plan', gist: 'two' })?.text).toBe('Renamed “Launch” to “Launch plan”')
    expect(run(room, 'set_topic', { id: 'launch', title: 'Launch plan', gist: 'two' })).toBeNull()
    expect(room.board.topics).toHaveLength(1)
  })

  it('a made-up id with the current title updates the current topic', () => {
    const room = makeRoom()
    run(room, 'set_topic', { id: 'launch', title: 'Launch', gist: 'one', startSegmentId: 's1' })
    run(room, 'set_topic', { id: 'launch-2', title: 'launch', gist: 'two' })
    expect(room.board.topics.map(t => t.id)).toEqual(['launch'])
  })

  it('marks an earlier topic current again when people come back to it', () => {
    const room = makeRoom()
    run(room, 'set_topic', { id: 'a', title: 'A', gist: 'g', startSegmentId: 's1' })
    run(room, 'set_topic', { id: 'b', title: 'B', gist: 'g', startSegmentId: 's2' })
    expect(run(room, 'set_topic', { id: 'a', title: 'A', gist: 'g' })?.text).toBe('Back to “A”')
    expect(room.board.currentTopicId).toBe('a')
  })

  it('keeps topics in the order they started and never reuses an id', () => {
    const room = makeRoom()
    run(room, 'set_topic', { title: 'Later', gist: 'g', startSegmentId: 's3' })
    run(room, 'set_topic', { title: 'Earlier', gist: 'g', startSegmentId: 's1' })
    expect(room.board.topics.map(t => t.title)).toEqual(['Earlier', 'Later'])
    expect(new Set(room.board.topics.map(t => t.id)).size).toBe(2)
  })

  it('rejects a start segment that is not in the transcript, or still a draft', () => {
    const room = makeRoom()
    expect(() => run(room, 'set_topic', { title: 'X', gist: 'g', startSegmentId: 'seg-99' })).toThrow(/not a transcript segment/)
    expect(() => run(room, 'set_topic', { title: 'X', gist: 'g', startSegmentId: 'live:Marcus' })).toThrow(/not a transcript segment/)
    expect(room.board.topics).toEqual([])
  })

  it('rejects ids that are not kebab-case', () => {
    expect(() => run(makeRoom(), 'set_topic', { id: 'Launch Plan', title: 'X', gist: 'g' })).toThrow()
  })
})

describe('remove_topic', () => {
  it('takes a topic off the agenda and moves "current" back', () => {
    const room = makeRoom()
    run(room, 'set_topic', { id: 'a', title: 'A', gist: 'g', startSegmentId: 's1' })
    run(room, 'set_topic', { id: 'b', title: 'B', gist: 'g', startSegmentId: 's2' })
    expect(run(room, 'remove_topic', { id: 'b' })?.text).toBe('Took “B” off the agenda')
    expect(room.board.currentTopicId).toBe('a')
  })

  it('an unknown topic is an error', () => {
    expect(() => run(makeRoom(), 'remove_topic', { id: 'nope' })).toThrow(/no topic nope/)
  })
})

describe('group_notes', () => {
  const withNotes = () =>
    makeRoom({
      notes: [note('n1', 'idea', 'One', 's1'), note('n2', 'idea', 'Two', 's2'), note('n3', 'idea', 'Three', 's3'), note('gone', 'idea', 'Deleted', 's3', { dismissed: true })],
    })

  it('sorts notes into columns', () => {
    const room = withNotes()
    const res = run(room, 'group_notes', { id: 'risks', title: 'Risks', columns: [{ label: 'Easy', noteIds: ['n1'] }, { label: 'Hard', noteIds: ['n2', 'n3'] }] })
    expect(res).toMatchObject({ text: 'Sorted 3 notes into Easy · Hard', target: 'cluster', refs: ['risks'] })
    expect(run(room, 'group_notes', { id: 'risks', title: 'Risks', columns: [{ label: 'All', noteIds: ['n1'] }] })?.text).toMatch(/^Re-sorted/)
  })

  it('a note lives in one cluster: sorting it elsewhere takes it out of the other', () => {
    const room = withNotes()
    run(room, 'group_notes', { id: 'a', title: 'A', columns: [{ label: 'x', noteIds: ['n1', 'n2'] }] })
    run(room, 'group_notes', { id: 'b', title: 'B', columns: [{ label: 'y', noteIds: ['n2'] }] })
    expect(room.board.clusters.find(c => c.id === 'a')?.columns[0].noteIds).toEqual(['n1'])
    // a cluster left empty goes away
    run(room, 'group_notes', { id: 'c', title: 'C', columns: [{ label: 'z', noteIds: ['n1'] }] })
    expect(room.board.clusters.map(c => c.id)).toEqual(['b', 'c'])
  })

  it('rejects unknown and deleted notes, and changes nothing', () => {
    const room = withNotes()
    expect(() => run(room, 'group_notes', { id: 'a', title: 'A', columns: [{ label: 'x', noteIds: ['n1', 'zzz'] }] })).toThrow(/zzz is not on the board/)
    expect(() => run(room, 'group_notes', { id: 'a', title: 'A', columns: [{ label: 'x', noteIds: ['gone'] }] })).toThrow(/not on the board/)
    expect(room.board.clusters).toEqual([])
  })

  it('rejects a note in two columns, and all-empty columns', () => {
    const room = withNotes()
    expect(() =>
      run(room, 'group_notes', { id: 'a', title: 'A', columns: [{ label: 'x', noteIds: ['n1'] }, { label: 'y', noteIds: ['n1'] }] }),
    ).toThrow(/more than one column/)
    expect(() => run(room, 'group_notes', { id: 'a', title: 'A', columns: [{ label: 'x', noteIds: [] }] })).toThrow(/every column is empty/)
  })

  it('remove_cluster puts the notes back; removing it twice changes nothing', () => {
    const room = withNotes()
    run(room, 'group_notes', { id: 'a', title: 'A', columns: [{ label: 'x', noteIds: ['n1'] }] })
    expect(run(room, 'remove_cluster', { id: 'a' })?.text).toBe('Put the sorted notes back')
    expect(run(room, 'remove_cluster', { id: 'a' })).toBeNull()
  })
})

describe('the diagram', () => {
  it('adds, updates, renames and flags nodes', () => {
    const room = makeRoom()
    expect(run(room, 'upsert_node', node('api', 'App API'))?.text).toBe('Added App API to the diagram')
    expect(run(room, 'upsert_node', { ...node('api', 'App API'), detail: 'v2' })?.text).toBe('Updated App API')
    expect(run(room, 'upsert_node', node('api', 'Mobile API'))?.text).toBe('Renamed App API to Mobile API')
    expect(run(room, 'upsert_node', { ...node('api', 'Mobile API'), kind: 'risk' })?.text).toBe('Flagged Mobile API as a risk')
    expect(room.board.diagram.nodes).toHaveLength(1)
  })

  it('connects two existing nodes; the same pair again relabels it', () => {
    const room = makeRoom()
    run(room, 'upsert_node', node('a', 'A'))
    run(room, 'upsert_node', node('b', 'B'))
    expect(run(room, 'connect', { from: 'a', to: 'b' })?.text).toBe('Connected A → B')
    expect(run(room, 'connect', { from: 'a', to: 'b' })).toBeNull()
    expect(run(room, 'connect', { from: 'a', to: 'b', label: 'calls' })?.text).toBe('Relabelled A → B')
    expect(room.board.diagram.edges).toEqual([{ id: 'a->b', from: 'a', to: 'b', label: 'calls' }])
  })

  it('rejects a self-edge and an unknown node', () => {
    const room = makeRoom()
    run(room, 'upsert_node', node('a', 'A'))
    expect(() => run(room, 'connect', { from: 'a', to: 'a' })).toThrow(/two different nodes/)
    expect(() => run(room, 'connect', { from: 'a', to: 'nope' })).toThrow(/unknown node nope/)
    expect(room.board.diagram.edges).toEqual([])
  })

  it('disconnects, and removing a node takes its arrows', () => {
    const room = makeRoom()
    for (const id of ['a', 'b', 'c']) run(room, 'upsert_node', node(id))
    run(room, 'connect', { from: 'a', to: 'b' })
    run(room, 'connect', { from: 'b', to: 'c' })
    expect(run(room, 'disconnect', { from: 'a', to: 'b' })?.text).toBe('Removed the arrow a → b')
    expect(run(room, 'disconnect', { from: 'a', to: 'b' })).toBeNull()
    expect(run(room, 'remove_node', { id: 'b' })?.text).toBe('Removed b from the diagram')
    expect(room.board.diagram.edges).toEqual([])
    expect(run(room, 'remove_node', { id: 'b' })).toBeNull()
  })

  it('titles the diagram once', () => {
    const room = makeRoom()
    expect(run(room, 'set_diagram_title', { title: 'Checkout flow' })?.text).toBe('Titled the diagram “Checkout flow”')
    expect(run(room, 'set_diagram_title', { title: 'Checkout flow' })).toBeNull()
  })

  it('cites only segments that exist; none is fine for a typed request', () => {
    const room = makeRoom()
    expect(() => run(room, 'upsert_node', { ...node('a'), segmentIds: ['s1', 'request'] })).toThrow(/request is not in the transcript/)
    expect(room.board.diagram.nodes).toEqual([])
    run(room, 'upsert_node', { ...node('a'), segmentIds: ['s1'] })
    run(room, 'upsert_node', { ...node('b'), segmentIds: [] })
    expect(room.board.diagram.nodes.map(n => n.segmentIds)).toEqual([['s1'], []])
  })
})

describe('set_comparison', () => {
  const cmp = (over: object = {}) => ({
    id: 'queue-vs-retry',
    title: 'Queue or retries',
    options: [{ label: 'Queue' }, { label: 'Retries' }],
    rows: [{ criterion: 'Time', cells: ['a week', 'two days'] }],
    segmentIds: ['s3'],
    ...over,
  })

  it('starts, updates and marks the choice', () => {
    const room = makeRoom()
    expect(run(room, 'set_comparison', cmp())?.text).toBe('Started comparing Queue vs Retries')
    expect(run(room, 'set_comparison', cmp({ title: 'Queue vs retries' }))?.text).toBe('Updated the comparison “Queue vs retries”')
    expect(run(room, 'set_comparison', cmp({ options: [{ label: 'Queue', chosen: true }, { label: 'Retries' }] }))?.text).toBe('Marked Queue as the choice')
    expect(room.board.comparisons).toHaveLength(1)
  })

  it('needs exactly one cell per option', () => {
    expect(() => run(makeRoom(), 'set_comparison', cmp({ rows: [{ criterion: 'Time', cells: ['a', 'b', 'c'] }] }))).toThrow(/has 3 cells but there are 2 options/)
    expect(() => run(makeRoom(), 'set_comparison', cmp({ rows: [{ criterion: 'Time', cells: ['a'] }] }))).toThrow(/1 cells/)
  })

  it('needs two to four options', () => {
    expect(() => run(makeRoom(), 'set_comparison', cmp({ options: [{ label: 'Only' }], rows: [] }))).toThrow()
  })

  it('rejects made-up segment ids', () => {
    const room = makeRoom()
    expect(() => run(room, 'set_comparison', cmp({ segmentIds: ['s3', 'seg-404'] }))).toThrow(/seg-404 is not in the transcript/)
    expect(room.board.comparisons).toEqual([])
  })

  it('remove_comparison', () => {
    const room = makeRoom()
    run(room, 'set_comparison', cmp())
    expect(run(room, 'remove_comparison', { id: 'queue-vs-retry' })?.text).toBe('Removed a comparison')
    expect(run(room, 'remove_comparison', { id: 'queue-vs-retry' })).toBeNull()
  })
})

describe('the timeline', () => {
  const ms = (over: object = {}) => ({ id: 'review', date: 'Dec 8', order: 20261208, text: 'App store review', segmentId: 's2', ...over })

  it('adds and moves milestones, sorted by date', () => {
    const room = makeRoom()
    expect(run(room, 'add_milestone', ms())?.text).toBe('Added Dec 8: App store review on the timeline')
    run(room, 'add_milestone', ms({ id: 'sync', date: 'Thursday', order: 20261126, text: 'Next sync' }))
    expect(room.board.milestones.map(m => m.id)).toEqual(['sync', 'review'])
    expect(run(room, 'add_milestone', ms({ date: 'Dec 1', order: 20261201 }))?.text).toBe('Moved Dec 1: App store review on the timeline')
  })

  it('rejects a segment that does not exist, e.g. "request" for a typed ask', () => {
    const room = makeRoom()
    expect(() => run(room, 'add_milestone', ms({ segmentId: 'request' }))).toThrow(/request is not in the transcript/)
    expect(room.board.milestones).toEqual([])
  })

  it('takes null for a date that came from a typed request, and stores no segment', () => {
    const room = makeRoom()
    run(room, 'add_milestone', ms({ segmentId: null }))
    expect(room.board.milestones[0]).not.toHaveProperty('segmentId')
  })

  it('needs the segment said explicitly (a missing one is not the same as none)', () => {
    const { segmentId: _, ...without } = ms()
    expect(() => run(makeRoom(), 'add_milestone', without)).toThrow()
  })

  it('remove_milestone', () => {
    const room = makeRoom()
    run(room, 'add_milestone', ms())
    expect(run(room, 'remove_milestone', { id: 'review' })?.text).toBe('Removed a milestone')
    expect(run(room, 'remove_milestone', { id: 'review' })).toBeNull()
  })
})

describe('resolve_question', () => {
  const withQuestion = () => makeRoom({ notes: [note('q1', 'question', 'Who briefs support?', 's1'), note('i1', 'idea', 'Queue', 's3')] })

  it('marks an open question answered and returns the note to broadcast', () => {
    const room = withQuestion()
    const res = run(room, 'resolve_question', { noteId: 'q1', answer: 'Priya', segmentId: 's2' })
    expect(res).toMatchObject({ target: 'notes', refs: ['q1'] })
    expect(res?.notes?.[0].answer).toEqual({ text: 'Priya', segmentId: 's2' })
  })

  it('an answer from a typed request has no segment', () => {
    const room = withQuestion()
    run(room, 'resolve_question', { noteId: 'q1', answer: 'Priya', segmentId: null })
    expect(room.notes[0].answer).toEqual({ text: 'Priya' })
  })

  it('rejects ideas, unknown notes and unknown segments', () => {
    const room = withQuestion()
    expect(() => run(room, 'resolve_question', { noteId: 'i1', answer: 'x', segmentId: 's2' })).toThrow(/no open question i1/)
    expect(() => run(room, 'resolve_question', { noteId: 'zz', answer: 'x', segmentId: 's2' })).toThrow(/no open question/)
    expect(() => run(room, 'resolve_question', { noteId: 'q1', answer: 'x', segmentId: 'nope' })).toThrow(/nope is not in the transcript/)
    expect(room.notes[0].answer).toBeUndefined()
  })
})
