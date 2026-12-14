import { DIAGRAM_NODE, type Diagram, type DiagramEdge, type DiagramNode, type Point } from '@openroom/shared'

/**
 * Models are bad at coordinates, so Claude only says *what* is in the diagram
 * and how it connects. This decides *where* it goes, the way you'd draw it on
 * a whiteboard: steps flow left to right, and a long flow wraps into the next
 * row like text. Nodes keep their ids, so the board animates them to their new
 * spots when something is added in the middle.
 *
 * Meeting diagrams are small (a handful to ~15 nodes), so a simple ranked
 * layout reads better than a general graph layout that keeps growing sideways.
 */

const NODE_W = DIAGRAM_NODE.w
const NODE_H = DIAGRAM_NODE.h
const GAP_X = 128 // between ranks, room for an arrow label
const GAP_Y = 40 // between nodes stacked in one rank
const ROW_GAP = 96 // between wrapped rows
const PAD = 12
const MAX_PER_ROW = 4

type Box = { x: number; y: number }

export function layoutDiagram(diagram: Diagram): Diagram {
  const nodes = diagram.nodes
  if (nodes.length === 0) return { ...diagram, edges: [], width: 0, height: 0 }

  const ids = new Set(nodes.map(n => n.id))
  const edges = diagram.edges.filter(e => ids.has(e.from) && ids.has(e.to) && e.from !== e.to)
  const rank = rankNodes(nodes, edges)

  // ranks → rows of at most MAX_PER_ROW ranks, balanced (7 ranks → 4 + 3)
  const rankCount = Math.max(...rank.values()) + 1
  const rows = Math.ceil(rankCount / MAX_PER_ROW)
  const perRow = Math.ceil(rankCount / rows)

  const byRank: DiagramNode[][] = Array.from({ length: rankCount }, () => [])
  for (const n of nodes) byRank[rank.get(n.id)!].push(n)

  // row heights: the tallest stack in the row
  const rowHeight = Array.from({ length: rows }, (_, r) => {
    const tallest = Math.max(...byRank.slice(r * perRow, r * perRow + perRow).map(s => s.length))
    return tallest * NODE_H + (tallest - 1) * GAP_Y
  })
  const rowTop = rowHeight.map((_, r) => PAD + rowHeight.slice(0, r).reduce((a, h) => a + h + ROW_GAP, 0))

  const pos = new Map<string, Box>()
  byRank.forEach((stack, k) => {
    const row = Math.floor(k / perRow)
    const col = k % perRow
    const stackH = stack.length * NODE_H + (stack.length - 1) * GAP_Y
    const top = rowTop[row] + (rowHeight[row] - stackH) / 2
    stack.forEach((n, i) => pos.set(n.id, { x: PAD + col * (NODE_W + GAP_X), y: top + i * (NODE_H + GAP_Y) }))
  })

  const routed = edges.map(e => route(e, pos.get(e.from)!, pos.get(e.to)!, rowTop, rowHeight))

  // wide enough for the nodes and for arrows that loop round the right edge
  const nodesW = PAD * 2 + Math.min(perRow, rankCount) * NODE_W + (Math.min(perRow, rankCount) - 1) * GAP_X
  const width = Math.max(nodesW, ...routed.flatMap(e => e.points ?? []).map(p => p.x + PAD))
  const height = rowTop[rows - 1] + rowHeight[rows - 1] + PAD

  return {
    ...diagram,
    nodes: nodes.map(n => ({ ...n, ...pos.get(n.id) })),
    edges: routed,
    width,
    height,
  }
}

/** Longest path from the sources, ignoring edges that close a cycle. */
function rankNodes(nodes: DiagramNode[], edges: DiagramEdge[]) {
  const out = new Map<string, string[]>(nodes.map(n => [n.id, []]))
  const indeg = new Map<string, number>(nodes.map(n => [n.id, 0]))
  const state = new Map<string, 'open' | 'done'>()
  const keep: DiagramEdge[] = []

  // drop back edges (DFS in model order) so ranking terminates
  const adj = new Map<string, DiagramEdge[]>(nodes.map(n => [n.id, []]))
  for (const e of edges) adj.get(e.from)!.push(e)
  const visit = (id: string) => {
    state.set(id, 'open')
    for (const e of adj.get(id)!) {
      if (state.get(e.to) === 'open') continue // back edge
      keep.push(e)
      if (!state.has(e.to)) visit(e.to)
    }
    state.set(id, 'done')
  }
  for (const n of nodes) if (!state.has(n.id)) visit(n.id)

  for (const e of keep) {
    out.get(e.from)!.push(e.to)
    indeg.set(e.to, indeg.get(e.to)! + 1)
  }
  const rank = new Map<string, number>(nodes.map(n => [n.id, 0]))
  const queue = nodes.filter(n => indeg.get(n.id) === 0).map(n => n.id)
  while (queue.length) {
    const id = queue.shift()!
    for (const to of out.get(id)!) {
      rank.set(to, Math.max(rank.get(to)!, rank.get(id)! + 1))
      indeg.set(to, indeg.get(to)! - 1)
      if (indeg.get(to) === 0) queue.push(to)
    }
  }
  return rank
}

/** Orthogonal route between two boxes, plus a spot for the label. */
function route(e: DiagramEdge, a: Box, b: Box, rowTop: number[], rowHeight: number[]): DiagramEdge {
  const rowOf = (y: number) => rowTop.findLastIndex(t => y >= t - 1)
  const ra = rowOf(a.y)
  const rb = rowOf(b.y)
  const ay = a.y + NODE_H / 2
  const by = b.y + NODE_H / 2
  let points: Point[]
  let labelAt: Point

  if (ra === rb && b.x > a.x) {
    // forward in the same row
    const x1 = a.x + NODE_W
    const x2 = b.x
    const mid = (x1 + x2) / 2
    points = ay === by ? [{ x: x1, y: ay }, { x: x2, y: by }] : [{ x: x1, y: ay }, { x: mid, y: ay }, { x: mid, y: by }, { x: x2, y: by }]
    labelAt = { x: mid, y: ay === by ? ay - 13 : (ay + by) / 2 }
  } else if (ra === rb && b.x === a.x) {
    // stacked in the same rank
    const [top, bottom] = a.y < b.y ? [a, b] : [b, a]
    const x = a.x + NODE_W / 2
    points = a.y < b.y ? [{ x, y: top.y + NODE_H }, { x, y: bottom.y }] : [{ x, y: bottom.y }, { x, y: top.y + NODE_H }]
    labelAt = { x: x + 36, y: (top.y + NODE_H + bottom.y) / 2 }
  } else if (rb > ra) {
    // wraps to a later row: out the right side, down the margin, back along the gap, into the top
    // (leaving from the bottom would cut through a node stacked under the source)
    const gapY = rowTop[ra] + rowHeight[ra] + ROW_GAP / 2
    const out = a.x + NODE_W + 24
    const bx = b.x + NODE_W / 2
    points = [{ x: a.x + NODE_W, y: ay }, { x: out, y: ay }, { x: out, y: gapY }, { x: bx, y: gapY }, { x: bx, y: b.y }]
    labelAt = { x: (out + bx) / 2, y: gapY }
  } else {
    // goes back: loop under the source row
    const below = rowTop[ra] + rowHeight[ra] + 16
    const ax = a.x + NODE_W / 2
    const bx = b.x + NODE_W / 2 + 12
    points = [{ x: ax, y: a.y + NODE_H }, { x: ax, y: below }, { x: bx, y: below }, { x: bx, y: b.y + NODE_H }]
    labelAt = { x: (ax + bx) / 2, y: below }
  }
  return { ...e, points, labelAt }
}
