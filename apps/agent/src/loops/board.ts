import type { Mastra } from '@mastra/core'
import { RequestContext } from '@mastra/core/request-context'
import type { Note } from '@openroom/shared'
import { env } from '../env.ts'
import type { BoardRequestContext } from '../mastra/tools/board-tools.ts'
import { rooms } from '../room/store.ts'
import { anthropicOptions, modelId, timedCall } from './model.ts'
import { CACHE, liveNotes, noteText, quoted, selectionBlock, transcriptBlocks } from './transcript.ts'
import type { Ask } from './types.ts'

/**
 * The board agent: Opus with board tools keeps the structure of the board:
 * the topic, sticky clusters, a diagram, comparisons, the timeline.
 *
 *   trigger  every ~25 s when there's new speech, right away for an ask
 *            ("Claude, …" or the board's Ask box), and once more at the end
 *            (the controller schedules it: one run at a time, asks in order)
 *   prompt   transcript blocks (cached), the stickies, the board, the request
 *   call     Opus, streaming tool calls, 90 s deadline
 *   apply    each tool call edits the room as it happens (mastra/tools/board-tools.ts)
 */

const WINDOW = 80 // segments of context (at least)

export async function runBoardAgent(mastra: Mastra, roomId: string, ask?: Ask) {
  const room = rooms.get(roomId)
  if (!room) return

  // ── prompt ──
  // Stable first, changing last, so the prompt cache can reuse the front:
  // whole transcript blocks (never change), then the newest block and the
  // notes, then the board state, today's date and the request.
  const { diagram, ...rest } = room.board
  const board = {
    ...rest,
    diagram: {
      title: diagram.title,
      nodes: diagram.nodes.map(({ x, y, ...n }) => n),
      edges: diagram.edges,
    },
  }
  const label = (n: Note) =>
    [n.kind, n.value, noteText(n), n.owner && `owner ${n.owner}`, n.answer && `answered: ${n.answer.text}`]
      .filter(Boolean)
      .join(' · ')
  const notes = liveNotes(room.notes)
  const content = [
    ...transcriptBlocks(room.segments.filter(s => s.final), WINDOW),
    {
      type: 'text' as const,
      text: ['Sticky notes on the board (id, kind, text):', ...(notes.length ? notes.map(n => `- [${n.id}] ${label(n)}`) : ['(none)'])].join('\n'),
      providerOptions: CACHE,
    },
    {
      type: 'text' as const,
      text: [
        `Board now: <board>${JSON.stringify(board)}</board>`,
        `Today: ${new Date().toISOString().slice(0, 10)}`,
        ask
          ? [`Someone asked you directly${ask.spoken ? ' (out loud)' : ''}: ${quoted(ask.from, ask.text)}`, selectionBlock(ask.selection)]
              .filter(Boolean)
              .join('\n')
          : 'Update the board if something new happened.',
      ].join('\n\n'),
    },
  ]

  // ── call ──
  const requestContext = new RequestContext<BoardRequestContext>()
  requestContext.set('roomId', roomId)
  const agent = mastra.getAgentById('board-agent')
  const model = await modelId(agent)
  rooms.setStatus(roomId, 'thinking')
  try {
    await timedCall(roomId, 'board agent', model, async abortSignal => {
      const stream = await agent.stream([{ role: 'user', content }], {
        requestContext,
        maxSteps: 24,
        providerOptions: anthropicOptions(model, env.OPENROOM_BOARD_EFFORT),
        abortSignal,
      })
      // ── apply: the tools edit the room as they're called; we just show it ──
      const tools: string[] = []
      for await (const chunk of stream.fullStream) {
        if (chunk.type === 'tool-call') {
          tools.push(chunk.payload.toolName)
          rooms.setStatus(roomId, 'drawing')
        }
        if (chunk.type === 'error') throw chunk.payload.error
        if (chunk.type === 'abort') throw new Error('board agent run aborted (timed out)')
      }
      return { result: undefined, usage: await stream.totalUsage, tools }
    })
  } finally {
    rooms.doneWorking(roomId)
  }
}
