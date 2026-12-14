import { DIAGRAM_NODE, type Diagram, type DiagramEdge, type DiagramNode } from '@openroom/shared'

/**
 * Models are bad at coordinates, so Claude only says *what* is in the diagram
 * and how it connects. This decides *where* it goes, the way you'd draw it on
 * a whiteboard: steps flow left to right, and a long flow wraps into the next
 * row like text. Nodes keep their ids, so the board animates them to their new
 * spots when something is added in the middle.
 *
 * Meeting diagrams are small (a handful to ~15 nodes), so a simple ranked
 * layout reads better than a general graph layout that keeps growing sideways.
 * Arrows aren't routed here: tldraw's elbow arrows route themselves between
 * the boxes they're bound to.
 */

const NODE_W = DIAGRAM_NODE.w
const NODE_H = DIAGRAM_NODE.h
const GAP_X = 128 // between ranks, room for an arrow label
const GAP_Y = 40 // between nodes stacked in one rank
const ROW_GAP = 96 // between wrapped rows
const PAD = 12
const MAX_PER_ROW = 4

type Point = { x: number; y: number }

export function layoutDiagram(diagram: Diagram): Diagram {
  const nodes = diagram.nodes
  if (nodes.length === 0) return { ...diagram, edges: [], width: 0, height: 0 }

  const ids = new Set(nodes.map(node => node.id))
  // only arrows between two different nodes that exist (the board ops reject the rest; this keeps old saves tidy)
  const edges = diagram.edges
    .filter(edge => ids.has(edge.from) && ids.has(edge.to) && edge.from !== edge.to)
    .map(({ id, from, to, label }): DiagramEdge => ({ id, from, to, ...(label !== undefined ? { label } : {}) }))
  const rank = rankNodes(nodes, edges)

  // ranks → rows of at most MAX_PER_ROW ranks, balanced (7 ranks → 4 + 3)
  const rankCount = Math.max(...rank.values()) + 1
  const rows = Math.ceil(rankCount / MAX_PER_ROW)
  const perRow = Math.ceil(rankCount / rows)

  const byRank: DiagramNode[][] = Array.from({ length: rankCount }, () => [])
  for (const node of nodes) byRank[rank.get(node.id)!].push(node)

  // row heights: the tallest stack in the row
  const rowHeight = Array.from({ length: rows }, (_, r) => {
    const tallest = Math.max(...byRank.slice(r * perRow, r * perRow + perRow).map(stack => stack.length))
    return tallest * NODE_H + (tallest - 1) * GAP_Y
  })
  const rowTop = rowHeight.map((_, r) => PAD + rowHeight.slice(0, r).reduce((a, h) => a + h + ROW_GAP, 0))

  const pos = new Map<string, Point>()
  byRank.forEach((stack, k) => {
    const row = Math.floor(k / perRow)
    const col = k % perRow
    const stackH = stack.length * NODE_H + (stack.length - 1) * GAP_Y
    const top = rowTop[row] + (rowHeight[row] - stackH) / 2
    stack.forEach((node, i) => {
      pos.set(node.id, { x: PAD + col * (NODE_W + GAP_X), y: top + i * (NODE_H + GAP_Y) })
    })
  })

  const columns = Math.min(perRow, rankCount)
  const width = PAD * 2 + columns * NODE_W + (columns - 1) * GAP_X
  const height = rowTop[rows - 1] + rowHeight[rows - 1] + PAD

  return {
    ...diagram,
    nodes: nodes.map(node => ({ ...node, ...pos.get(node.id) })),
    edges,
    width,
    height,
  }
}

/** Longest path from the sources, ignoring edges that close a cycle. */
function rankNodes(nodes: DiagramNode[], edges: DiagramEdge[]) {
  const out = new Map<string, string[]>(nodes.map(node => [node.id, []]))
  const indeg = new Map<string, number>(nodes.map(node => [node.id, 0]))
  const state = new Map<string, 'open' | 'done'>()
  const keep: DiagramEdge[] = []

  // drop back edges (DFS in model order) so ranking terminates
  const adj = new Map<string, DiagramEdge[]>(nodes.map(node => [node.id, []]))
  for (const edge of edges) adj.get(edge.from)!.push(edge)
  const visit = (id: string) => {
    state.set(id, 'open')
    for (const edge of adj.get(id)!) {
      if (state.get(edge.to) === 'open') continue // back edge
      keep.push(edge)
      if (!state.has(edge.to)) visit(edge.to)
    }
    state.set(id, 'done')
  }
  for (const node of nodes) if (!state.has(node.id)) visit(node.id)

  for (const edge of keep) {
    out.get(edge.from)!.push(edge.to)
    indeg.set(edge.to, indeg.get(edge.to)! + 1)
  }
  const rank = new Map<string, number>(nodes.map(node => [node.id, 0]))
  const queue = nodes.filter(node => indeg.get(node.id) === 0).map(node => node.id)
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
