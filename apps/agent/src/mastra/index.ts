import { Mastra } from '@mastra/core'
import { boardAgent } from './agents/board-agent.ts'
import { highlighter } from './agents/highlighter.ts'
import { routes } from './routes.ts'

export const mastra = new Mastra({
  agents: { highlighter, boardAgent },
  server: {
    port: Number(process.env.PORT ?? 4111),
    cors: { origin: '*', allowMethods: ['GET', 'POST', 'OPTIONS'], allowHeaders: ['Content-Type'] },
    apiRoutes: routes,
  },
})
