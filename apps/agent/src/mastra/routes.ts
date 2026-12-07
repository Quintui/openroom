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

  // Dev only: load a fixture board + rail without spending tokens (design the UI, test tldraw).
  registerApiRoute('/rooms/:id/dev/fixture', {
    method: 'POST',
    handler: async c => {
      if (process.env.NODE_ENV === 'production') return c.json({ error: 'not found' }, 404)
      const id = c.req.param('id')
      const room = rooms.get(id)
      if (!room) return c.json({ error: 'not found' }, 404)
      await rooms.updateBoard(id, board => {
        board.title = 'Mobile checkout flow'
        board.nodes = [
          { id: 'mobile-app', label: 'Mobile app', kind: 'box', segmentIds: ['seg-1'] },
          { id: 'app-api', label: 'App API', kind: 'box', segmentIds: ['seg-3'] },
          { id: 'queue', label: 'Payment queue', kind: 'decision', segmentIds: ['seg-3', 'seg-6'] },
          { id: 'payments', label: 'Payments service', kind: 'risk', segmentIds: ['seg-1', 'seg-2'] },
          { id: 'stripe-webhook', label: 'Stripe webhook', kind: 'box', segmentIds: ['seg-4'] },
          { id: 'order-service', label: 'Order service', kind: 'box', segmentIds: ['seg-5'] },
        ]
        board.edges = [
          { id: 'mobile-app->app-api', from: 'mobile-app', to: 'app-api' },
          { id: 'app-api->queue', from: 'app-api', to: 'queue', label: 'enqueue' },
          { id: 'queue->payments', from: 'queue', to: 'payments' },
          { id: 'payments->stripe-webhook', from: 'payments', to: 'stripe-webhook' },
          { id: 'stripe-webhook->order-service', from: 'stripe-webhook', to: 'order-service', label: 'marks paid' },
        ]
      })
      const seg = (i: number) => room.segments.find(s => s.id === `seg-${i}` && s.final)
      const add = (i: number, kind: 'highlight' | 'decision' | 'action' | 'question', text: string, quote: string, owner?: string) => {
        if (seg(i)) rooms.addRail(id, { kind, text, quote, owner, segmentId: `seg-${i}` })
      }
      add(1, 'highlight', 'Most timeouts happen in payments', "that's where most of the timeouts happen")
      add(6, 'decision', 'Add a queue in front of payments', "let's go with the queue")
      add(7, 'highlight', 'Ship after the 15th (App Store review)', "we can't ship before the fifteenth")
      add(8, 'action', 'Submit build for review by the 8th', 'submit the build for review by the eighth', 'Priya')
      add(12, 'question', 'Keep the old web checkout running?', 'do we keep it running in parallel?')
      return c.json({ ok: true })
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
