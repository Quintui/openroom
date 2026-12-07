import { registerApiRoute } from '@mastra/core/server'
import { AskBody, CreateRoomBody, type RoomEvent } from '@openroom/shared'
import { getController, openRoom } from '../room/controller.ts'
import { rooms } from '../room/store.ts'

/**
 * openroom's HTTP API, served by the Mastra server next to its built-in routes.
 *
 *   POST /rooms               start a meeting (mock replay, or a bot joining a Meet)
 *   GET  /rooms/:id           room snapshot
 *   GET  /rooms/:id/events    live updates (Server-Sent Events)
 *   POST /rooms/:id/ask       "Ask Claude" box on the board
 */
export const routes = [
  registerApiRoute('/rooms', {
    method: 'POST',
    handler: async c => {
      const body = CreateRoomBody.safeParse(await c.req.json().catch(() => ({})))
      if (!body.success) return c.json({ error: body.error.issues }, 400)
      const room = await openRoom(c.get('mastra'), body.data)
      return c.json({ id: room.id, url: `/r/${room.id}` }, 201)
    },
  }),

  registerApiRoute('/rooms/:id', {
    method: 'GET',
    handler: async c => {
      const room = rooms.get(c.req.param('id'))
      return room ? c.json(room) : c.json({ error: 'not found' }, 404)
    },
  }),

  registerApiRoute('/rooms/:id/events', {
    method: 'GET',
    handler: async c => {
      const id = c.req.param('id')
      const room = rooms.get(id)
      if (!room) return c.json({ error: 'not found' }, 404)

      const encoder = new TextEncoder()
      let cleanup = () => {}
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          const send = (event: RoomEvent) =>
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
          send({ type: 'snapshot', room })
          const unsubscribe = rooms.subscribe(id, send)
          const ping = setInterval(() => controller.enqueue(encoder.encode(': ping\n\n')), 15_000)
          cleanup = () => {
            unsubscribe()
            clearInterval(ping)
          }
          c.req.raw.signal.addEventListener('abort', () => {
            cleanup()
            controller.close()
          })
        },
        cancel() {
          cleanup()
        },
      })
      return new Response(body, {
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        },
      })
    },
  }),

  registerApiRoute('/rooms/:id/ask', {
    method: 'POST',
    handler: async c => {
      const controller = getController(c.req.param('id'))
      if (!controller) return c.json({ error: 'not found' }, 404)
      const body = AskBody.safeParse(await c.req.json().catch(() => ({})))
      if (!body.success) return c.json({ error: body.error.issues }, 400)
      controller.ask(body.data.text, body.data.from)
      return c.json({ ok: true })
    },
  }),
]
