import { registerApiRoute } from '@mastra/core/server'
import { AskBody, CreateRoomBody, type RoomEvent } from '@openroom/shared'
import { RecallMeeting, recallToken } from '../meeting/recall.ts'
import { closeCanvas } from '../canvas/server.ts'
import { closeRoom, getController, openRoom } from '../room/controller.ts'
import { rooms } from '../room/store.ts'

/**
 * openroom's HTTP API, served by the Mastra server next to its built-in routes.
 *
 *   POST /rooms               start a meeting (mock replay, or a bot joining a Meet)
 *   GET  /rooms               every meeting, newest first (the list on the home page)
 *   GET  /rooms/:id           room snapshot
 *   DELETE /rooms/:id         delete a finished meeting and its board
 *   GET  /rooms/:id/events    live updates (Server-Sent Events)
 *   POST /rooms/:id/ask       "Ask Claude" box on the board
 *   POST /recall/:id          Recall's transcript webhook (via the web app's /hooks/recall/:id)
 */
export const routes = [
  // for the host's health check
  registerApiRoute('/health', { method: 'GET', handler: async c => c.json({ ok: true }) }),

  registerApiRoute('/rooms', {
    method: 'POST',
    handler: async c => {
      const body = CreateRoomBody.safeParse(await c.req.json().catch(() => ({})))
      if (!body.success) return c.json({ error: body.error.issues }, 400)
      try {
        const room = await openRoom(c.get('mastra'), body.data)
        return c.json({ id: room.id, url: `/r/${room.id}` }, 201)
      } catch (err) {
        // usually the meeting bot refused the request: show why on the start page
        console.error('[openroom] could not start the room:', err)
        return c.json({ error: `Couldn’t send the bot: ${String(err).replace(/^Error: /, '').slice(0, 300)}` }, 502)
      }
    },
  }),

  registerApiRoute('/rooms', {
    method: 'GET',
    handler: async c => c.json(rooms.list()),
  }),

  registerApiRoute('/rooms/:id', {
    method: 'DELETE',
    handler: async c => {
      const id = c.req.param('id')
      const room = rooms.get(id)
      if (!room) return c.json({ error: 'not found' }, 404)
      if (room.status !== 'ended') return c.json({ error: 'The meeting is still running' }, 409)
      closeRoom(id)
      rooms.delete(id)
      closeCanvas(id)
      return c.json({ ok: true })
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
      controller.ask(body.data.text, body.data.from, body.data.selection)
      return c.json({ ok: true })
    },
  }),

  registerApiRoute('/recall/:id', {
    method: 'POST',
    handler: async c => {
      const id = c.req.param('id')
      if (c.req.query('token') !== recallToken(id)) return c.json({ error: 'bad token' }, 401)
      const meeting = getController(id)?.meeting
      // answer 200 even for a room that's gone, so Recall doesn't keep retrying
      if (meeting instanceof RecallMeeting) meeting.handleEvent(await c.req.json().catch(() => ({})))
      return c.json({ ok: true })
    },
  }),
]
