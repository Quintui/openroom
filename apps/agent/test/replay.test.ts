import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { CreateRoomBody, type Room } from '@openroom/shared'
import { plan } from '../src/canvas/plan.ts'
import { fakeMastra } from './helpers.ts'

// the board itself is planned below with plan(); no canvas server here
vi.mock('../src/canvas/server.ts', () => ({ openCanvas: vi.fn(), closeCanvas: vi.fn(), retireClaude: vi.fn() }))

const { openRoom } = await import('../src/room/controller.ts')
const { rooms } = await import('../src/room/store.ts')

/**
 * End to end: the demo meeting (scripts/launch-planning.json) replayed by the
 * mock source, with the recorded agent run (launch-planning.agent.json), on
 * fake time. Everything goes through the real controller, store, board ops and
 * diagram layout, then the end of the meeting and the summary.
 */
let room: Room

beforeAll(async () => {
  vi.useFakeTimers()
  const { mastra, calls } = fakeMastra()
  const started = await openRoom(mastra, CreateRoomBody.parse({ source: 'mock', agent: 'scripted', speed: 50, title: 'Launch planning' }))
  for (let i = 0; i < 2000 && rooms.require(started.id).status !== 'ended'; i++) await vi.advanceTimersByTimeAsync(100)
  room = rooms.require(started.id)
  // the recorded run never calls a model
  expect(calls).toEqual([])
})

afterAll(() => {
  vi.useRealTimers()
})

/** The parts of the room that say what happened, without ids made up at run time or timestamps. */
function meaningful(r: Room) {
  const noteRef = new Map(r.notes.map((n, i) => [n.id, `note-${i}`]))
  return {
    status: r.status,
    meetingDate: r.meetingDate,
    participants: r.participants,
    lines: r.segments.filter(s => s.final).length,
    notes: r.notes.map(n => [n.kind, n.text, n.segmentId, n.quote, n.owner, n.due, n.value, n.answer?.text].filter(x => x !== undefined).join(' | ')),
    topics: r.board.topics.map(t => `${t.id} @${t.segmentId ?? '-'}: ${t.title}`),
    currentTopic: r.board.currentTopicId,
    clusters: r.board.clusters.map(c => ({ id: c.id, title: c.title, columns: c.columns.map(col => `${col.label}: ${col.noteIds.map(id => noteRef.get(id)).join(', ')}`) })),
    diagram: {
      title: r.board.diagram.title,
      nodes: r.board.diagram.nodes.map(n => `${n.id} (${n.kind}) at ${n.x},${n.y}`),
      edges: r.board.diagram.edges.map(e => `${e.id}${e.label ? ` "${e.label}"` : ''}`),
    },
    comparisons: r.board.comparisons.map(c => ({ id: c.id, options: c.options.map(o => `${o.label}${o.chosen ? ' ✓' : ''}`), rows: c.rows.length })),
    milestones: r.board.milestones.map(m => `${m.order} ${m.date}: ${m.text} @${m.segmentId}`),
    activity: r.activity.map(a => a.text),
    suggestions: r.suggestions.map(s => `${s.kind}: ${s.title}`),
    summary: r.summary?.status === 'ready' ? { ...r.summary, createdAt: undefined } : r.summary,
  }
}

describe('the demo meeting, replayed end to end', () => {
  it('ends, with the whole transcript', () => {
    expect(room.status).toBe('ended')
    expect(room.meetingDate).toBe('2026-11-24')
    expect(room.segments.every(s => s.final)).toBe(true)
    expect(room.segments).toHaveLength(28)
  })

  it('every note, topic and board item points at a line that was said', () => {
    const said = new Set(room.segments.map(s => s.id))
    for (const n of room.notes) expect(said.has(n.segmentId), n.text).toBe(true)
    for (const t of room.board.topics) {
      expect(t.id).toMatch(/^[a-z0-9-]+$/)
      if (t.segmentId) expect(said.has(t.segmentId)).toBe(true)
    }
    for (const m of room.board.milestones) if (m.segmentId) expect(said.has(m.segmentId)).toBe(true)
    for (const n of room.board.diagram.nodes) for (const id of n.segmentIds) expect(said.has(id)).toBe(true)
    const noteIds = new Set(room.notes.map(n => n.id))
    for (const c of room.board.clusters) for (const col of c.columns) for (const id of col.noteIds) expect(noteIds.has(id)).toBe(true)
  })

  it('the "Next sync" milestone points at the line that says Thursday', () => {
    const sync = room.board.milestones.find(m => m.text === 'Next sync')
    expect(sync).toMatchObject({ date: 'Thursday', order: 20261126 })
    const line = room.segments.find(s => s.id === sync?.segmentId)
    expect(line?.text).toMatch(/Thursday/)
  })

  it('ends with a summary built from the recording', () => {
    expect(room.summary).toMatchObject({ status: 'ready', by: 'replay' })
    if (room.summary?.status !== 'ready') return
    expect(room.summary.summary.length).toBeGreaterThan(20)
    expect(room.summary.decisions.length).toBeGreaterThan(0)
    expect(room.summary.actions.every(a => a.owner)).toBe(true)
  })

  it('draws a board where every shape has its own id', () => {
    const { frames, items } = plan(room)
    const ids = [...frames.map(f => f.id), ...items.map(i => i.id)]
    expect(new Set(ids).size).toBe(ids.length)
    expect(items.filter(i => i.kind === 'sticky')).toHaveLength(room.notes.filter(n => !n.dismissed).length)
  })

  it('matches the recorded result', () => {
    expect(meaningful(room)).toMatchSnapshot()
  })
})
