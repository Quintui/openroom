import { createShapeId, type TLShapeId } from '@tldraw/tlschema'
import { DIAGRAM_NODE, noteShapeKey, type ActivityTarget, type Comparison, type DiagramNode, type Note, type Room } from '@openroom/shared'

/**
 * Room → what should be on the whiteboard. Pure: no editor, no canvas, so it's
 * easy to reason about (and to test). claude.ts compares the plan with the
 * canvas and writes only the difference.
 *
 * The board is a handful of frames, laid out in two columns:
 *
 *   ┌ Notes (sticky per note, one column per agenda topic) ┐  ┌ Diagram ───────┐
 *   └──────────────────────────────────────────────────────┘  └────────────────┘
 *   ┌ <cluster title> (Claude sorted these on request) ────┐  ┌ <comparison> ──┐
 *   └──────────────────────────────────────────────────────┘  └────────────────┘
 *   ┌ Timeline ────────────────────────────────────────────┐
 *
 * Every shape has a stable id derived from what it shows, so an update moves
 * or edits the existing shape instead of drawing a new one.
 */

export const STICKY = 200
const GAP = 16
const PAD = 32
const LABEL_H = 44
const COL_GAP = 40
const FRAME_GAP = 112
const MAX_ROWS = 4

export const sid = (key: string) => createShapeId(key)

type Text = { lines: { text: string; bold?: boolean }[] }

export type FramePlan = {
  key: string
  id: TLShapeId
  name: string
  color: 'black' | 'blue'
  x: number
  y: number
  w: number
  h: number
  target: ActivityTarget
  /** what's in it (for "reveal" and Claude's cursor) */
  refs: string[]
}

export type ItemPlan =
  | { kind: 'sticky'; id: TLShapeId; parent: TLShapeId; x: number; y: number; note: Note; speaker?: string }
  | { kind: 'label'; id: TLShapeId; parent: TLShapeId; x: number; y: number; w: number; text: string }
  | {
      kind: 'geo'
      id: TLShapeId
      parent: TLShapeId
      x: number
      y: number
      w: number
      h: number
      geo: 'rectangle' | 'ellipse' | 'diamond' | 'oval' | 'cloud'
      color: 'black' | 'grey' | 'blue' | 'green' | 'red' | 'violet'
      fill: 'none' | 'semi' | 'solid'
      dash: 'solid' | 'dashed'
      text: Text
      ref: string
      segmentIds: string[]
    }
  | { kind: 'arrow'; id: TLShapeId; parent: TLShapeId; from: TLShapeId; to: TLShapeId; label?: string; ref: string }

export type Plan = { frames: FramePlan[]; items: ItemPlan[] }

export type Box = { x: number; y: number; w: number; h: number }

/** What's already on the page that Claude's frames must not land on. */
export type Surroundings = {
  /** people's own shapes on the page */
  obstacles: Box[]
  /** Claude's frames someone dragged somewhere: they stay put, and the rest flows around them */
  pinned: Map<TLShapeId, Box>
}

/** The ids sync and the overlays use for a ref (note id, node id, cluster id…). */
export const shapeIdFor = {
  /** the browser finds a note's sticky the same way (noteShapeKey in @openroom/shared) */
  note: (id: string) => sid(noteShapeKey(id)),
  node: (id: string) => sid(`node:${id}`),
  milestone: (id: string) => sid(`ms:${id}`),
}

export function plan(room: Room, around: Surroundings = { obstacles: [], pinned: new Map() }): Plan {
  const { board, segments } = room
  // a sticky someone deleted on the board is off the board for good (until they undo)
  const notes = room.notes.filter(note => !note.dismissed)
  const segById = new Map(segments.map(segment => [segment.id, segment]))
  const left: FramePlan[] = []
  const right: FramePlan[] = []
  const items: ItemPlan[] = []

  // ── stickies ────────────────────────────────────────────────────────────
  const clustered = new Set(board.clusters.flatMap(cluster => cluster.columns.flatMap(col => col.noteIds)))
  const loose = notes.filter(note => !clustered.has(note.id))

  if (loose.length) {
    // one column per agenda topic, in meeting order; notes before the first topic go with it
    const topics = board.topics.length ? board.topics : [{ id: 'all', title: 'Notes', startMs: 0, gist: '' }]
    const columns = topics.map(topic => ({ key: topic.id, label: topic.title, notes: [] as Note[] }))
    for (const note of loose) {
      const saidAt = segById.get(note.segmentId)?.startMs ?? 0
      let column = 0
      for (let k = 0; k < topics.length; k++) if (topics[k].startMs <= saidAt) column = k
      columns[column].notes.push(note)
    }
    const frame = stickyFrame(
      'notes',
      'Notes',
      'black',
      'notes',
      columns.filter(column => column.notes.length),
      items,
      segById,
    )
    left.push(frame)
  }

  const noteById = new Map(notes.map(note => [note.id, note]))
  for (const cluster of board.clusters) {
    const columns = cluster.columns.map((col, i) => ({
      key: `${i}`,
      label: col.label,
      notes: col.noteIds.map(id => noteById.get(id)).filter((note): note is Note => !!note),
    }))
    const frame = stickyFrame(`cluster:${cluster.id}`, cluster.title, 'blue', 'cluster', columns, items, segById)
    frame.refs.push(cluster.id)
    left.push(frame)
  }

  // ── diagram ─────────────────────────────────────────────────────────────
  const diagram = board.diagram
  if (diagram.nodes.length) {
    const id = sid('frame:diagram')
    right.push({
      key: 'diagram',
      id,
      name: diagram.title || 'Diagram',
      color: 'black',
      x: 0,
      y: 0,
      w: diagram.width + PAD * 2,
      h: diagram.height + PAD * 2,
      target: 'diagram',
      refs: diagram.nodes.map(node => node.id),
    })
    for (const node of diagram.nodes) {
      items.push({
        kind: 'geo',
        id: shapeIdFor.node(node.id),
        parent: id,
        x: PAD + (node.x ?? 0),
        y: PAD + (node.y ?? 0),
        w: DIAGRAM_NODE.w,
        h: DIAGRAM_NODE.h,
        ...nodeStyle(node),
        text: { lines: [{ text: node.label, bold: true }, ...(node.detail ? [{ text: node.detail }] : [])] },
        ref: node.id,
        segmentIds: node.segmentIds,
      })
    }
    for (const edge of diagram.edges) {
      items.push({
        kind: 'arrow',
        id: sid(`edge:${edge.id}`),
        parent: id,
        from: shapeIdFor.node(edge.from),
        to: shapeIdFor.node(edge.to),
        label: edge.label,
        ref: edge.id,
      })
    }
  }

  // ── comparisons ─────────────────────────────────────────────────────────
  for (const comparison of board.comparisons) right.push(comparisonFrame(comparison, items))

  // ── timeline ────────────────────────────────────────────────────────────
  const milestones = board.milestones
  if (milestones.length) {
    const id = sid('frame:timeline')
    const W = 200
    const H = 92
    const STEP = W + 64
    left.push({
      key: 'timeline',
      id,
      name: 'Timeline',
      color: 'black',
      x: 0,
      y: 0,
      w: PAD * 2 + milestones.length * STEP - 64,
      h: PAD * 2 + H,
      target: 'timeline',
      refs: milestones.map(milestone => milestone.id),
    })
    milestones.forEach((milestone, i) => {
      items.push({
        kind: 'geo',
        id: shapeIdFor.milestone(milestone.id),
        parent: id,
        x: PAD + i * STEP,
        y: PAD,
        w: W,
        h: H,
        geo: 'rectangle',
        color: 'black',
        fill: 'none',
        dash: 'solid',
        text: { lines: [{ text: milestone.date, bold: true }, { text: milestone.text }, ...(milestone.owner ? [{ text: milestone.owner }] : [])] },
        ref: milestone.id,
        segmentIds: milestone.segmentId ? [milestone.segmentId] : [],
      })
      if (i > 0) {
        const previous = milestones[i - 1]
        items.push({
          kind: 'arrow',
          id: sid(`ms-edge:${previous.id}->${milestone.id}`),
          parent: id,
          from: shapeIdFor.milestone(previous.id),
          to: shapeIdFor.milestone(milestone.id),
          ref: milestone.id,
        })
      }
    })
  }

  // ── place the frames: two columns, flowing around what's already there ──
  const taken: Box[] = [...around.obstacles]
  for (const frame of [...left, ...right]) {
    const at = around.pinned.get(frame.id)
    if (at) taken.push({ ...at, w: frame.w, h: frame.h })
  }
  const stack = (frames: FramePlan[], x: number) => {
    let y = 0
    for (const frame of frames) {
      const at = around.pinned.get(frame.id)
      if (at) {
        // someone put it there: leave it, it's already in `taken`
        frame.x = at.x
        frame.y = at.y
        continue
      }
      y = freeY(taken, x, y, frame.w, frame.h)
      frame.x = x
      frame.y = y
      taken.push({ x, y, w: frame.w, h: frame.h })
      y += frame.h + FRAME_GAP
    }
  }
  stack(left, 0)
  const leftW = Math.max(0, ...left.filter(frame => !around.pinned.has(frame.id)).map(frame => frame.w))
  stack(right, left.length ? leftW + FRAME_GAP : 0)

  return { frames: [...left, ...right], items }
}

/** The first y at or below `y` where a w×h box at x clears everything taken (with a gap). */
function freeY(taken: Box[], x: number, y: number, w: number, h: number) {
  const M = FRAME_GAP / 2
  for (let guard = 0; guard < 200; guard++) {
    const hit = taken.filter(box => x < box.x + box.w + M && box.x < x + w + M && y < box.y + box.h + M && box.y < y + h + M)
    if (!hit.length) return y
    y = Math.max(...hit.map(box => box.y + box.h + M))
  }
  return y
}

/** A frame of sticky columns: a label on top of each, stickies stacked (wrapping after MAX_ROWS). */
function stickyFrame(
  key: string,
  name: string,
  color: FramePlan['color'],
  target: ActivityTarget,
  columns: { key: string; label: string; notes: Note[] }[],
  items: ItemPlan[],
  segById: Map<string, { speaker: string }>,
): FramePlan {
  const id = sid(`frame:${key}`)
  let x = PAD
  let rowsMax = 1
  const refs: string[] = []
  columns.forEach((col, ci) => {
    const sub = Math.max(1, Math.ceil(col.notes.length / MAX_ROWS))
    const w = sub * STICKY + (sub - 1) * GAP
    items.push({ kind: 'label', id: sid(`label:${key}:${col.key}`), parent: id, x, y: PAD - 6, w, text: col.label })
    col.notes.forEach((note, i) => {
      const row = i % MAX_ROWS
      const subColumn = Math.floor(i / MAX_ROWS)
      rowsMax = Math.max(rowsMax, row + 1)
      refs.push(note.id)
      items.push({
        kind: 'sticky',
        id: shapeIdFor.note(note.id),
        parent: id,
        x: x + subColumn * (STICKY + GAP),
        y: PAD + LABEL_H + row * (STICKY + GAP),
        note,
        speaker: segById.get(note.segmentId)?.speaker,
      })
    })
    x += w + (ci < columns.length - 1 ? COL_GAP : 0)
  })
  return {
    key,
    id,
    name,
    color,
    x: 0,
    y: 0,
    w: Math.max(x + PAD, 320),
    h: PAD + LABEL_H + rowsMax * STICKY + (rowsMax - 1) * GAP + PAD,
    target,
    refs,
  }
}

function comparisonFrame(comparison: Comparison, items: ItemPlan[]): FramePlan {
  const id = sid(`frame:cmp:${comparison.id}`)
  const CRIT = 150
  const OPT = 220
  const ROW = 64
  const G = 8
  const top = PAD
  comparison.options.forEach((option, oi) => {
    items.push({
      kind: 'geo',
      id: sid(`cmp:${comparison.id}:h:${oi}`),
      parent: id,
      x: PAD + CRIT + G + oi * (OPT + G),
      y: top,
      w: OPT,
      h: ROW,
      geo: 'rectangle',
      color: option.chosen ? 'green' : 'black',
      fill: option.chosen ? 'semi' : 'none',
      dash: 'solid',
      text: { lines: [{ text: option.chosen ? `✓ ${option.label}` : option.label, bold: true }] },
      ref: comparison.id,
      segmentIds: comparison.segmentIds,
    })
  })
  comparison.rows.forEach((row, ri) => {
    const y = top + (ri + 1) * (ROW + G)
    items.push({ kind: 'label', id: sid(`cmp:${comparison.id}:r:${ri}`), parent: id, x: PAD, y: y + 18, w: CRIT, text: row.criterion })
    // one cell per option: set_comparison checks it, this keeps older saved boards inside the frame
    comparison.options.forEach((option, ci) => {
      const cell = row.cells[ci] ?? ''
      const chosen = option.chosen
      items.push({
        kind: 'geo',
        id: sid(`cmp:${comparison.id}:${ri}:${ci}`),
        parent: id,
        x: PAD + CRIT + G + ci * (OPT + G),
        y,
        w: OPT,
        h: ROW,
        geo: 'rectangle',
        color: chosen ? 'green' : 'grey',
        fill: 'none',
        dash: 'solid',
        text: { lines: [{ text: cell }] },
        ref: comparison.id,
        segmentIds: comparison.segmentIds,
      })
    })
  })
  return {
    key: `cmp:${comparison.id}`,
    id,
    name: comparison.title,
    color: 'black',
    x: 0,
    y: 0,
    w: PAD * 2 + CRIT + comparison.options.length * (OPT + G),
    h: PAD * 2 + (comparison.rows.length + 1) * (ROW + G) - G,
    target: 'comparison',
    refs: [comparison.id],
  }
}

function nodeStyle(node: DiagramNode): Pick<Extract<ItemPlan, { kind: 'geo' }>, 'geo' | 'color' | 'fill' | 'dash'> {
  switch (node.kind) {
    case 'store':
      return { geo: 'oval', color: 'blue', fill: 'semi', dash: 'solid' }
    case 'person':
      return { geo: 'ellipse', color: 'violet', fill: 'none', dash: 'solid' }
    case 'external':
      return { geo: 'rectangle', color: 'grey', fill: 'none', dash: 'dashed' }
    case 'decision':
      return { geo: 'diamond', color: 'blue', fill: 'none', dash: 'solid' }
    case 'risk':
      return { geo: 'rectangle', color: 'red', fill: 'semi', dash: 'dashed' }
    case 'step':
      return { geo: 'rectangle', color: 'grey', fill: 'none', dash: 'solid' }
    default:
      return { geo: 'rectangle', color: 'black', fill: 'none', dash: 'solid' }
  }
}
