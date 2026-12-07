import ELK from 'elkjs/lib/elk.bundled.js'
import type { Board } from '@openroom/shared'

/**
 * Models are bad at coordinates, so Claude only says *what* is on the board and
 * how it connects. ELK decides *where* it goes. Nodes keep their ids, so the
 * board animates shapes to their new spots instead of redrawing.
 */
const elk = new ELK()

const NODE_W = 220
const NODE_H = 96

export async function layoutBoard(board: Board): Promise<Board> {
  if (board.nodes.length === 0) return board

  const ids = new Set(board.nodes.map(n => n.id))
  const graph = await elk.layout({
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'RIGHT',
      'elk.spacing.nodeNode': '48',
      'elk.layered.spacing.nodeNodeBetweenLayers': '140',
      // wrap long chains into rows so a 6-step flow doesn't shrink to fit
      'elk.layered.wrapping.strategy': 'MULTI_EDGE',
      'elk.aspectRatio': '1.8',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
    },
    children: board.nodes.map(n => ({ id: n.id, width: NODE_W, height: NODE_H })),
    edges: board.edges
      .filter(e => ids.has(e.from) && ids.has(e.to))
      .map(e => ({ id: e.id, sources: [e.from], targets: [e.to] })),
  })

  const pos = new Map(graph.children?.map(c => [c.id, { x: c.x ?? 0, y: c.y ?? 0 }]))
  return {
    ...board,
    nodes: board.nodes.map(n => ({ ...n, ...pos.get(n.id) })),
  }
}
