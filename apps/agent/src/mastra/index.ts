import { Mastra } from '@mastra/core'
import { boardAgent } from './agents/board-agent.ts'
import { highlighter } from './agents/highlighter.ts'
import { teammate } from './agents/teammate.ts'
import { routes } from './routes.ts'
import { startCanvasServer } from '../canvas/server.ts'
import { rooms } from '../room/store.ts'

// meetings saved before the last restart
rooms.load()
// the shared whiteboard (tldraw sync), next to the API
startCanvasServer()

export const mastra = new Mastra({
  agents: { highlighter, boardAgent, teammate },
  server: {
    port: Number(process.env.PORT ?? 4111),
    cors: { origin: '*', allowMethods: ['GET', 'POST', 'DELETE', 'OPTIONS'], allowHeaders: ['Content-Type'] },
    apiRoutes: routes,
  },
})
