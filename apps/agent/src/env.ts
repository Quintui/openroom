import { z } from 'zod'

/**
 * Every setting the agent reads, parsed once at boot. A bad value fails here
 * with a clear message instead of halfway through a call (`Number('')` is 0,
 * and a 0 ms interval fires a thousand times a second).
 *
 * Renamed settings keep their old names as fallbacks, because a deploy may
 * still set them: OPENROOM_NOTES_* → OPENROOM_HIGHLIGHTER_*,
 * OPENROOM_SLOW_LOOP_MS → OPENROOM_BOARD_MS. See .env.example for each one.
 */

/** an unset or empty variable means "use the default" */
const blank = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v)
const str = () => z.preprocess(blank, z.string().trim().optional())
const ms = (fallback: number, min: number, max: number) =>
  z.preprocess(blank, z.coerce.number().int().min(min).max(max).default(fallback))
const Effort = z.preprocess(blank, z.enum(['low', 'medium', 'high', 'xhigh', 'max']).default('low'))
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

const Env = z.object({
  NODE_ENV: z.preprocess(blank, z.string().default('development')),
  PORT: z.preprocess(blank, z.coerce.number().int().min(1).max(65_535).default(4111)),
  SYNC_PORT: z.preprocess(blank, z.coerce.number().int().min(1).max(65_535).default(4112)),
  OPENROOM_DATA_DIR: z.preprocess(blank, z.string().default('.data')),
  OPENROOM_SCRIPTS_DIR: str(),

  ANTHROPIC_API_KEY: str(),
  PUBLIC_BOARD_URL: z.preprocess(blank, z.url().default('http://localhost:3000')),

  // who may use the app
  TEAM_PASSWORD: str(),
  SESSION_SECRET: str(),
  AGENT_TOKEN: str(),

  // the meeting bot for real calls: set explicitly, or the one whose key is set
  OPENROOM_MEETING_BOT: z.preprocess(blank, z.enum(['recall', 'vexa']).optional()),
  RECALL_API_KEY: str(),
  RECALL_REGION: z.preprocess(blank, z.enum(['us-west-2', 'us-east-1', 'eu-central-1', 'ap-northeast-1']).default('us-west-2')),
  VEXA_API_URL: z.preprocess(blank, z.url().optional()),
  VEXA_API_KEY: str(),
  VEXA_LANGUAGE: str(),
  /** what a shutdown does to bots in a call: leave (default), or stay and be picked up again after the restart */
  OPENROOM_SHUTDOWN_BOTS: z.preprocess(blank, z.enum(['leave', 'stay']).default('leave')),

  // the three loops
  OPENROOM_HIGHLIGHTER_MODEL: z.preprocess(blank, z.string().default('anthropic/claude-haiku-5-5')),
  OPENROOM_BOARD_MODEL: z.preprocess(blank, z.string().default('anthropic/claude-opus-5-5')),
  OPENROOM_TEAMMATE_MODEL: z.preprocess(blank, z.string().default('anthropic/claude-opus-5-5')),
  OPENROOM_HIGHLIGHTER_EFFORT: Effort,
  OPENROOM_BOARD_EFFORT: Effort,
  OPENROOM_TEAMMATE_EFFORT: Effort,
  OPENROOM_BOARD_MS: ms(25_000, 2_000, 600_000),
  OPENROOM_TEAMMATE_MS: ms(40_000, 5_000, 600_000),
  OPENROOM_TEAMMATE: z.preprocess(blank, z.enum(['on', 'off']).default('on')),

  // the notes writer: one call at the end of the meeting (loops/notes-writer.ts)
  OPENROOM_NOTES_WRITER_MODEL: z.preprocess(blank, z.string().default('anthropic/claude-opus-5-5')),
  OPENROOM_NOTES_WRITER_EFFORT: z.preprocess(blank, z.enum(['low', 'medium', 'high', 'xhigh', 'max']).default('low')),
})
export type Env = z.infer<typeof Env>

export function parseEnv(raw: NodeJS.ProcessEnv): Env {
  const parsed = Env.safeParse({
    ...raw,
    OPENROOM_HIGHLIGHTER_MODEL: raw.OPENROOM_HIGHLIGHTER_MODEL || raw.OPENROOM_NOTES_MODEL,
    OPENROOM_HIGHLIGHTER_EFFORT: raw.OPENROOM_HIGHLIGHTER_EFFORT || raw.OPENROOM_NOTES_EFFORT,
    OPENROOM_BOARD_MS: raw.OPENROOM_BOARD_MS || raw.OPENROOM_SLOW_LOOP_MS,
  })
  if (!parsed.success) {
    const lines = parsed.error.issues.map(i => `  ${i.path.join('.')}: ${i.message}`)
    throw new Error(`[openroom] Bad settings in the environment:\n${lines.join('\n')}`)
  }
  const env = parsed.data
  const missing: string[] = []
  // In production the app must never start open, or without a way to reach Claude.
  // (`mastra dev` runs the server with NODE_ENV=production too, and MASTRA_DEV=true.)
  if (env.NODE_ENV === 'production' && raw.MASTRA_DEV !== 'true') {
    for (const key of ['ANTHROPIC_API_KEY', 'TEAM_PASSWORD', 'SESSION_SECRET'] as const) if (!env[key]) missing.push(key)
    if (!raw.PUBLIC_BOARD_URL) missing.push('PUBLIC_BOARD_URL')
  }
  // a password without a signing secret would leave nobody able to sign in
  if (env.TEAM_PASSWORD && !env.SESSION_SECRET) missing.push('SESSION_SECRET (needed with TEAM_PASSWORD)')
  if (env.OPENROOM_MEETING_BOT === 'recall' && !env.RECALL_API_KEY) missing.push('RECALL_API_KEY (OPENROOM_MEETING_BOT=recall)')
  if (env.OPENROOM_MEETING_BOT === 'vexa' && !env.VEXA_API_URL) missing.push('VEXA_API_URL (OPENROOM_MEETING_BOT=vexa)')
  if (missing.length) throw new Error(`[openroom] Missing settings: ${missing.join(', ')}. See apps/agent/.env.example.`)
  return env
}

export const env = parseEnv(process.env)

/** Which bot joins real calls: the explicit choice, else the one that is set up, else none. */
export function meetingBot(): 'recall' | 'vexa' | undefined {
  if (env.OPENROOM_MEETING_BOT) return env.OPENROOM_MEETING_BOT
  if (env.RECALL_API_KEY) return 'recall'
  if (env.VEXA_API_URL) return 'vexa'
  return undefined
}

/** The team password is on: every browser needs a signed session (see @openroom/shared session.ts). */
export const authRequired = () => Boolean(env.TEAM_PASSWORD)
