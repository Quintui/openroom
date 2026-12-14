import { describe, expect, it } from 'vitest'
import type { Room } from '@openroom/shared'
import { type ItemPlan, plan, shapeIdFor } from '../src/canvas/plan.ts'
import { paragraphs, specFor } from '../src/canvas/shapes.ts'
import { layoutDiagram } from '../src/room/layout.ts'
import { makeRoom, note } from './helpers.ts'

type Sticky = Extract<ItemPlan, { kind: 'sticky' }>
const sticky = (items: ItemPlan[], noteId: string) => items.find((i): i is Sticky => i.kind === 'sticky' && i.note.id === noteId)
const labels = (items: ItemPlan[]) => items.filter((i): i is Extract<ItemPlan, { kind: 'label' }> => i.kind === 'label')

/** A room with two topics, notes in both, a cluster, a diagram, a comparison and a timeline. */
function fullRoom(): Room {
  const room = makeRoom({
    notes: [
      note('n1', 'number', 'checkouts fail', 's1', { value: '8%' }),
      note('n2', 'idea', 'Retry in the app', 's2'),
      note('n3', 'decision', 'Go with the queue', 's3'),
      note('n4', 'idea', 'Brief support', 's3'),
      note('n5', 'action', 'Write the alert', 's3', { owner: 'Marcus', due: 'Friday' }),
    ],
  })
  room.board.topics = [
    { id: 'launch', title: 'Launch', gist: '', startMs: 0, segmentId: 's1' },
    { id: 'queue', title: 'Queue', gist: '', startMs: 10_000, segmentId: 's3' },
  ]
  room.board.clusters = [{ id: 'risks', title: 'Risks', columns: [{ label: 'Easy', noteIds: ['n4'] }] }]
  room.board.diagram = layoutDiagram({
    title: 'Checkout',
    nodes: [
      { id: 'app', label: 'App', kind: 'service', segmentIds: [] },
      { id: 'queue', label: 'Queue', kind: 'store', segmentIds: ['s3'] },
    ],
    edges: [{ id: 'app->queue', from: 'app', to: 'queue' }],
    width: 0,
    height: 0,
  })
  room.board.comparisons = [
    {
      id: 'q-vs-r',
      title: 'Queue or retries',
      options: [{ label: 'Queue', chosen: true }, { label: 'Retries', chosen: false }],
      rows: [{ criterion: 'Time', cells: ['week', 'days'] }],
      segmentIds: ['s3'],
    },
  ]
  room.board.milestones = [
    { id: 'sync', date: 'Thursday', order: 20261126, text: 'Next sync', segmentId: 's3' },
    { id: 'review', date: 'Dec 8', order: 20261208, text: 'Review' },
  ]
  return room
}

describe('plan', () => {
  it('gives every frame and shape a unique, stable id', () => {
    const room = fullRoom()
    const a = plan(room)
    const ids = [...a.frames.map(f => f.id), ...a.items.map(i => i.id)]
    expect(new Set(ids).size).toBe(ids.length)
    // the same room plans the same ids (an update edits shapes instead of drawing new ones)
    const b = plan(room)
    expect([...b.frames.map(f => f.id), ...b.items.map(i => i.id)]).toEqual(ids)
    expect(a.frames.map(f => f.key)).toEqual(['notes', 'cluster:risks', 'timeline', 'diagram', 'cmp:q-vs-r'])
  })

  it('names stickies the way the browser looks for them', () => {
    expect(sticky(plan(fullRoom()).items, 'n2')?.id).toBe('shape:note:n2')
    expect(shapeIdFor.note('n2')).toBe('shape:note:n2')
  })

  it('leaves out deleted stickies', () => {
    const room = fullRoom()
    room.notes[1].dismissed = true
    expect(sticky(plan(room).items, 'n2')).toBeUndefined()
  })

  it('puts a sorted sticky in its cluster, not in the notes frame', () => {
    const items = plan(fullRoom()).items
    expect(sticky(items, 'n4')?.parent).toBe('shape:frame:cluster:risks')
    expect(sticky(items, 'n3')?.parent).toBe('shape:frame:notes')
  })

  it('a sticky someone rewrote shows their text, and they own its text from then on', () => {
    const room = fullRoom()
    room.notes[2].editedText = 'Queue, decided by Anna'
    const item = sticky(plan(room).items, 'n3')!
    const spec = specFor(item as Exclude<ItemPlan, { kind: 'arrow' }>)
    if (spec.type !== 'note') throw new Error('not a sticky')
    expect(paragraphs(spec.props.richText)).toContain('Queue, decided by Anna')
    expect(spec.owns).not.toContain('richText')
  })

  it('stickies go in their topic’s column: the first sticky of a new topic lands under its heading', () => {
    const room = fullRoom()
    const items = plan(room).items
    const [launch, queue] = labels(items).filter(l => l.parent === 'shape:frame:notes')
    expect([launch.text, queue.text]).toEqual(['Launch', 'Queue'])
    // said in s3, the segment that opened "Queue"
    const first = sticky(items, 'n3')!
    expect(first.x).toBe(queue.x)
    // said before it: under "Launch"
    expect(sticky(items, 'n2')!.x).toBe(launch.x)
  })

  it('notes said before the first topic go in its column; without topics there is one "Notes" column', () => {
    const room = fullRoom()
    room.board.topics[0].startMs = 4_000
    const items = plan(room).items
    expect(sticky(items, 'n1')!.x).toBe(labels(items)[0].x)
    room.board.topics = []
    expect(labels(plan(room).items).filter(l => l.parent === 'shape:frame:notes').map(l => l.text)).toEqual(['Notes'])
  })

  it('a topic with no stickies gets no column', () => {
    const room = fullRoom()
    room.board.topics.push({ id: 'later', title: 'Later', gist: '', startMs: 60_000 })
    expect(labels(plan(room).items).map(l => l.text)).not.toContain('Later')
  })

  it('a milestone without a segment points nowhere instead of at a made-up line', () => {
    const items = plan(fullRoom()).items
    const review = items.find(i => i.id === shapeIdFor.milestone('review'))
    expect(review?.kind === 'geo' && review.segmentIds).toEqual([])
  })

  it('draws one cell per option even for a row saved with too many cells', () => {
    const room = fullRoom()
    room.board.comparisons[0].rows[0].cells = ['a', 'b', 'c']
    const cells = plan(room).items.filter(i => i.id.startsWith('shape:cmp:q-vs-r:0:'))
    expect(cells).toHaveLength(2)
  })

  it('frames never overlap, and flow around people’s shapes and frames someone moved', () => {
    const room = fullRoom()
    const obstacle = { x: 0, y: 0, w: 400, h: 300 }
    const pinned = new Map([['shape:frame:diagram' as never, { x: 5000, y: 5000, w: 1, h: 1 }]])
    const { frames } = plan(room, { obstacles: [obstacle], pinned })
    const boxes = [...frames.map(f => ({ x: f.x, y: f.y, w: f.w, h: f.h })), obstacle]
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]]
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
        expect(overlap, `${i} and ${j} overlap`).toBe(false)
      }
    }
    expect(frames.find(f => f.key === 'diagram')).toMatchObject({ x: 5000, y: 5000 })
  })
})
