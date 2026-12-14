import { createShapeId, type TLShapeId } from '@tldraw/tlschema'
import { DIAGRAM_NODE, type ActivityTarget, type Comparison, type DiagramNode, type Note, type Room } from '@openroom/shared'

/**
 * Room → what should be on the whiteboard. Pure: no editor here, so it's easy
 * to reason about. claude.ts writes the plan onto the shared canvas.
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
  note: (id: string) => sid(`note:${id}`),
  node: (id: string) => sid(`node:${id}`),
  milestone: (id: string) => sid(`ms:${id}`),
}

export function plan(room: Room, around: Surroundings = { obstacles: [], pinned: new Map() }): Plan {
  const { board, notes, segments } = room
  const segById = new Map(segments.map(s => [s.id, s]))
  const left: FramePlan[] = []
  const right: FramePlan[] = []
  const items: ItemPlan[] = []

  // ── stickies ────────────────────────────────────────────────────────────
  const clustered = new Set(board.clusters.flatMap(c => c.columns.flatMap(col => col.noteIds)))
  const loose = notes.filter(n => !clustered.has(n.id))

  if (loose.length) {
    // one column per agenda topic, in meeting order; notes before the first topic go with it
    const topics = board.topics.length ? board.topics : [{ id: 'all', title: 'Notes', startMs: 0, gist: '' }]
    const columns = topics.map(t => ({ key: t.id, label: t.title, notes: [] as Note[] }))
    for (const n of loose) {
      const at = segById.get(n.segmentId)?.startMs ?? 0
      let i = 0
      for (let k = 0; k < topics.length; k++) if (topics[k].startMs <= at) i = k
      columns[i].notes.push(n)
    }
    const frame = stickyFrame(
      'notes',
      'Notes',
      'black',
      'notes',
      columns.filter(c => c.notes.length),
      items,
      segById,
    )
    left.push(frame)
  }

  for (const c of board.clusters) {
    const byId = new Map(notes.map(n => [n.id, n]))
    const columns = c.columns.map((col, i) => ({
      key: `${i}`,
      label: col.label,
      notes: col.noteIds.map(id => byId.get(id)).filter((n): n is Note => !!n),
    }))
    const frame = stickyFrame(`cluster:${c.id}`, c.title, 'blue', 'cluster', columns, items, segById)
    frame.refs.push(c.id)
    left.push(frame)
  }

  // ── diagram ─────────────────────────────────────────────────────────────
  const d = board.diagram
  if (d.nodes.length) {
    const id = sid('frame:diagram')
    right.push({
      key: 'diagram',
      id,
      name: d.title || 'Diagram',
      color: 'black',
      x: 0,
      y: 0,
      w: d.width + PAD * 2,
      h: d.height + PAD * 2,
      target: 'diagram',
      refs: d.nodes.map(n => n.id),
    })
    for (const n of d.nodes) {
      items.push({
        kind: 'geo',
        id: shapeIdFor.node(n.id),
        parent: id,
        x: PAD + (n.x ?? 0),
        y: PAD + (n.y ?? 0),
        w: DIAGRAM_NODE.w,
        h: DIAGRAM_NODE.h,
        ...nodeStyle(n),
        text: { lines: [{ text: n.label, bold: true }, ...(n.detail ? [{ text: n.detail }] : [])] },
        ref: n.id,
        segmentIds: n.segmentIds,
      })
    }
    for (const e of d.edges) {
      items.push({
        kind: 'arrow',
        id: sid(`edge:${e.id}`),
        parent: id,
        from: shapeIdFor.node(e.from),
        to: shapeIdFor.node(e.to),
        label: e.label,
        ref: e.id,
      })
    }
  }

  // ── comparisons ─────────────────────────────────────────────────────────
  for (const c of board.comparisons) right.push(comparisonFrame(c, items))

  // ── timeline ────────────────────────────────────────────────────────────
  const ms = board.milestones
  if (ms.length) {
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
      w: PAD * 2 + ms.length * STEP - 64,
      h: PAD * 2 + H,
      target: 'timeline',
      refs: ms.map(m => m.id),
    })
    ms.forEach((m, i) => {
      items.push({
        kind: 'geo',
        id: shapeIdFor.milestone(m.id),
        parent: id,
        x: PAD + i * STEP,
        y: PAD,
        w: W,
        h: H,
        geo: 'rectangle',
        color: 'black',
        fill: 'none',
        dash: 'solid',
        text: { lines: [{ text: m.date, bold: true }, { text: m.text }, ...(m.owner ? [{ text: m.owner }] : [])] },
        ref: m.id,
        segmentIds: [m.segmentId],
      })
      if (i > 0) {
        items.push({
          kind: 'arrow',
          id: sid(`ms-edge:${ms[i - 1].id}->${m.id}`),
          parent: id,
          from: shapeIdFor.milestone(ms[i - 1].id),
          to: shapeIdFor.milestone(m.id),
          ref: m.id,
        })
      }
    })
  }

  // ── place the frames: two columns, flowing around what's already there ──
  const taken: Box[] = [...around.obstacles]
  for (const f of [...left, ...right]) {
    const at = around.pinned.get(f.id)
    if (at) taken.push({ ...at, w: f.w, h: f.h })
  }
  const stack = (frames: FramePlan[], x: number) => {
    let y = 0
    for (const f of frames) {
      const at = around.pinned.get(f.id)
      if (at) {
        // someone put it there: leave it, it's already in `taken`
        f.x = at.x
        f.y = at.y
        continue
      }
      y = freeY(taken, x, y, f.w, f.h)
      f.x = x
      f.y = y
      taken.push({ x, y, w: f.w, h: f.h })
      y += f.h + FRAME_GAP
    }
  }
  stack(left, 0)
  const leftW = Math.max(0, ...left.filter(f => !around.pinned.has(f.id)).map(f => f.w))
  stack(right, left.length ? leftW + FRAME_GAP : 0)

  return { frames: [...left, ...right], items }
}

/** The first y at or below `y` where a w×h box at x clears everything taken (with a gap). */
function freeY(taken: Box[], x: number, y: number, w: number, h: number) {
  const M = FRAME_GAP / 2
  for (let guard = 0; guard < 200; guard++) {
    const hit = taken.filter(b => x < b.x + b.w + M && b.x < x + w + M && y < b.y + b.h + M && b.y < y + h + M)
    if (!hit.length) return y
    y = Math.max(...hit.map(b => b.y + b.h + M))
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
    col.notes.forEach((n, i) => {
      const r = i % MAX_ROWS
      const c = Math.floor(i / MAX_ROWS)
      rowsMax = Math.max(rowsMax, r + 1)
      refs.push(n.id)
      items.push({
        kind: 'sticky',
        id: shapeIdFor.note(n.id),
        parent: id,
        x: x + c * (STICKY + GAP),
        y: PAD + LABEL_H + r * (STICKY + GAP),
        note: n,
        speaker: segById.get(n.segmentId)?.speaker,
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

function comparisonFrame(c: Comparison, items: ItemPlan[]): FramePlan {
  const id = sid(`frame:cmp:${c.id}`)
  const CRIT = 150
  const OPT = 220
  const ROW = 64
  const G = 8
  const top = PAD
  c.options.forEach((o, oi) => {
    items.push({
      kind: 'geo',
      id: sid(`cmp:${c.id}:h:${oi}`),
      parent: id,
      x: PAD + CRIT + G + oi * (OPT + G),
      y: top,
      w: OPT,
      h: ROW,
      geo: 'rectangle',
      color: o.chosen ? 'green' : 'black',
      fill: o.chosen ? 'semi' : 'none',
      dash: 'solid',
      text: { lines: [{ text: o.chosen ? `✓ ${o.label}` : o.label, bold: true }] },
      ref: c.id,
      segmentIds: c.segmentIds,
    })
  })
  c.rows.forEach((r, ri) => {
    const y = top + (ri + 1) * (ROW + G)
    items.push({ kind: 'label', id: sid(`cmp:${c.id}:r:${ri}`), parent: id, x: PAD, y: y + 18, w: CRIT, text: r.criterion })
    r.cells.forEach((cell, ci) => {
      const chosen = c.options[ci]?.chosen
      items.push({
        kind: 'geo',
        id: sid(`cmp:${c.id}:${ri}:${ci}`),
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
        ref: c.id,
        segmentIds: c.segmentIds,
      })
    })
  })
  return {
    key: `cmp:${c.id}`,
    id,
    name: c.title,
    color: 'black',
    x: 0,
    y: 0,
    w: PAD * 2 + CRIT + c.options.length * (OPT + G),
    h: PAD * 2 + (c.rows.length + 1) * (ROW + G) - G,
    target: 'comparison',
    refs: [c.id],
  }
}

function nodeStyle(n: DiagramNode): Pick<Extract<ItemPlan, { kind: 'geo' }>, 'geo' | 'color' | 'fill' | 'dash'> {
  switch (n.kind) {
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
