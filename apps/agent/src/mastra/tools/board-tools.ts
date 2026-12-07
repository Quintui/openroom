import { createTool } from '@mastra/core/tools'
import { z } from 'zod'
import { NodeKind } from '@openroom/shared'
import { rooms } from '../../room/store.ts'

/**
 * The board agent's hands. Each tool edits the semantic board of the room in
 * `requestContext.roomId`; the store re-runs layout and broadcasts the result.
 * Ids are chosen by the model and stay stable, so edits update shapes in place.
 */

export type BoardRequestContext = { roomId: string }

const roomIdOf = (ctx: { requestContext?: { get: (k: 'roomId') => unknown } }) => {
  const id = ctx.requestContext?.get('roomId')
  if (typeof id !== 'string') throw new Error('roomId missing from requestContext')
  return id
}

export const upsertNode = createTool({
  id: 'upsert_node',
  description:
    'Add a node to the board, or update the label/kind of an existing one. Use short kebab-case ids that describe the thing (e.g. "auth-service"). Reuse an id to edit that node.',
  inputSchema: z.object({
    id: z.string().describe('Stable kebab-case id'),
    label: z.string().describe('2–6 words, shown on the board'),
    kind: NodeKind.describe('box = a thing/system/step, note = context, decision, person, risk'),
    group: z.string().optional().describe('Optional lane, e.g. "frontend" or "Q1"'),
    segmentIds: z.array(z.string()).describe('Transcript segment ids that support this node'),
  }),
  execute: async (node, ctx) => {
    await rooms.updateBoard(roomIdOf(ctx), board => {
      const i = board.nodes.findIndex(n => n.id === node.id)
      if (i === -1) board.nodes.push(node)
      else board.nodes[i] = { ...board.nodes[i], ...node }
    })
    return { ok: true }
  },
})

export const connectNodes = createTool({
  id: 'connect',
  description: 'Draw an arrow between two existing nodes. Reusing the same from/to pair updates the label.',
  inputSchema: z.object({
    from: z.string(),
    to: z.string(),
    label: z.string().optional().describe('1–3 words, e.g. "calls", "blocks", "then"'),
  }),
  execute: async ({ from, to, label }, ctx) => {
    await rooms.updateBoard(roomIdOf(ctx), board => {
      const id = `${from}->${to}`
      const existing = board.edges.find(e => e.id === id)
      if (existing) existing.label = label
      else board.edges.push({ id, from, to, label })
    })
    return { ok: true }
  },
})

export const removeNode = createTool({
  id: 'remove_node',
  description: 'Remove a node (and its arrows) that is wrong or no longer relevant.',
  inputSchema: z.object({ id: z.string() }),
  execute: async ({ id }, ctx) => {
    await rooms.updateBoard(roomIdOf(ctx), board => {
      board.nodes = board.nodes.filter(n => n.id !== id)
      board.edges = board.edges.filter(e => e.from !== id && e.to !== id)
    })
    return { ok: true }
  },
})

export const setBoardTitle = createTool({
  id: 'set_board_title',
  description: 'Set the board title to the topic being discussed (3–6 words).',
  inputSchema: z.object({ title: z.string() }),
  execute: async ({ title }, ctx) => {
    await rooms.updateBoard(roomIdOf(ctx), board => {
      board.title = title
    })
    return { ok: true }
  },
})

export const boardTools = { upsertNode, connectNodes, removeNode, setBoardTitle }
