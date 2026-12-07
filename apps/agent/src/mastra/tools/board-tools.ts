import { createTool } from '@mastra/core/tools'
import { boardOps, type BoardOpName } from '../../room/board-ops.ts'
import { rooms } from '../../room/store.ts'

/**
 * The board agent's hands: one Mastra tool per board op (room/board-ops.ts).
 * Each tool edits the room in `requestContext.roomId`; the store re-runs the
 * diagram layout, broadcasts the change and logs it as Claude's activity.
 */

export type BoardRequestContext = { roomId: string }

const roomIdOf = (ctx: { requestContext?: { get: (k: 'roomId') => unknown } }) => {
  const id = ctx.requestContext?.get('roomId')
  if (typeof id !== 'string') throw new Error('roomId missing from requestContext')
  return id
}

const toTool = (name: BoardOpName) =>
  createTool({
    id: name,
    description: boardOps[name].description,
    inputSchema: boardOps[name].input,
    execute: async (input, ctx) => rooms.applyOp(roomIdOf(ctx), name, input),
  })

export const boardTools = Object.fromEntries(
  (Object.keys(boardOps) as BoardOpName[]).map(name => [name, toTool(name)]),
)
