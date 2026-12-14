import { z } from 'zod'

/**
 * The contract between the agent server and the board.
 *
 * The agent never draws pixels. It keeps a small, typed model of the meeting and
 * the web app renders it:
 *
 *   notes     fast loop (every finished sentence): ideas, decisions, action
 *             items, open questions, key numbers. Each one is a sticky note.
 *   board     slow loop (every ~25 s or "Claude, …"): the current topic and the
 *             agenda so far, sticky clusters ("sort these by…"), a diagram,
 *             option comparisons, a timeline
 *
 * The web app draws all of it on a tldraw whiteboard. People can move and edit
 * what Claude drew; the agent only owns the content, never the canvas.
 *   activity  a log of what Claude changed, shown inline in the transcript
 *   suggestions  what Claude says as a teammate: ideas, risks, looked-up
 *             facts and answers, shown inline in the transcript
 *
 * Everything keeps the id of the transcript segment it came from, so the board
 * can jump from any item back to the exact words.
 */

// ── Transcript ──────────────────────────────────────────────────────────────

export const TranscriptSegment = z.object({
  id: z.string(),
  speaker: z.string(),
  text: z.string(),
  /** ms since the meeting started */
  startMs: z.number(),
  /** false while the speech-to-text engine may still revise it */
  final: z.boolean(),
})
export type TranscriptSegment = z.infer<typeof TranscriptSegment>

// ── Notes (fast loop) ───────────────────────────────────────────────────────

/**
 * idea: a proposal, risk, concern or option someone put forward (brainstorm items)
 * decision · action · question · number: what the meeting produced
 */
export const NoteKind = z.enum(['idea', 'decision', 'action', 'question', 'number'])
export type NoteKind = z.infer<typeof NoteKind>

export const Note = z.object({
  id: z.string(),
  kind: NoteKind,
  /** short rewrite shown on the board */
  text: z.string(),
  /** action: who does it */
  owner: z.string().optional(),
  /** action: when, as said ("Dec 8", "Thursday") */
  due: z.string().optional(),
  /** number: the figure itself ("40%", "5 min") */
  value: z.string().optional(),
  /** provenance: the segment this came from … */
  segmentId: z.string(),
  /** … and the exact words in it to underline */
  quote: z.string(),
  /** question: set when someone answered it later */
  answer: z.object({ text: z.string(), segmentId: z.string() }).optional(),
  createdAt: z.number(),
})
export type Note = z.infer<typeof Note>

// ── Board (slow loop) ───────────────────────────────────────────────────────

export const Topic = z.object({
  id: z.string(),
  title: z.string(),
  /** one sentence: where the conversation is on this topic */
  gist: z.string(),
  startMs: z.number(),
})
export type Topic = z.infer<typeof Topic>

export const DiagramNodeKind = z.enum(['step', 'service', 'store', 'person', 'external', 'decision', 'risk'])
export type DiagramNodeKind = z.infer<typeof DiagramNodeKind>

/** Diagram node size in board pixels (the server lays out, the board draws). */
export const DIAGRAM_NODE = { w: 200, h: 84 } as const

export const Point = z.object({ x: z.number(), y: z.number() })
export type Point = z.infer<typeof Point>

export const DiagramNode = z.object({
  id: z.string(),
  label: z.string(),
  kind: DiagramNodeKind,
  /** a few words under the label */
  detail: z.string().optional(),
  segmentIds: z.array(z.string()).default([]),
  /** layout, filled in by the server (top-left corner) */
  x: z.number().optional(),
  y: z.number().optional(),
})
export type DiagramNode = z.infer<typeof DiagramNode>

export const DiagramEdge = z.object({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  label: z.string().optional(),
  /** routed by the server: start, bends, end */
  points: z.array(Point).optional(),
  /** where the label goes, filled in by the server */
  labelAt: Point.optional(),
})
export type DiagramEdge = z.infer<typeof DiagramEdge>

export const Diagram = z.object({
  title: z.string(),
  nodes: z.array(DiagramNode),
  edges: z.array(DiagramEdge),
  width: z.number().default(0),
  height: z.number().default(0),
})
export type Diagram = z.infer<typeof Diagram>

export const Comparison = z.object({
  id: z.string(),
  title: z.string(),
  options: z.array(z.object({ label: z.string(), chosen: z.boolean().default(false) })),
  /** one row per criterion, one cell per option (same order as options) */
  rows: z.array(z.object({ criterion: z.string(), cells: z.array(z.string()) })),
  segmentIds: z.array(z.string()).default([]),
})
export type Comparison = z.infer<typeof Comparison>

export const Milestone = z.object({
  id: z.string(),
  /** as shown: "Dec 8", "Thursday", "end of Q1" */
  date: z.string(),
  /** sort key, e.g. 20261208; relative dates get a best guess */
  order: z.number(),
  text: z.string(),
  owner: z.string().optional(),
  segmentId: z.string(),
})
export type Milestone = z.infer<typeof Milestone>

/**
 * Stickies Claude sorted on request ("Claude, sort these from easiest to
 * hardest"): a titled frame with labelled columns. A note sits in at most one
 * cluster; the rest stay in the default notes frame, grouped by kind.
 */
export const Cluster = z.object({
  id: z.string(),
  title: z.string(),
  columns: z.array(z.object({ label: z.string(), noteIds: z.array(z.string()) })),
})
export type Cluster = z.infer<typeof Cluster>

export const Board = z.object({
  topics: z.array(Topic),
  clusters: z.array(Cluster).default([]),
  diagram: Diagram,
  comparisons: z.array(Comparison),
  milestones: z.array(Milestone),
})
export type Board = z.infer<typeof Board>

export const emptyBoard = (): Board => ({
  topics: [],
  clusters: [],
  diagram: { title: '', nodes: [], edges: [], width: 0, height: 0 },
  comparisons: [],
  milestones: [],
})

// ── Activity ────────────────────────────────────────────────────────────────

export const ActivityTarget = z.enum(['topic', 'cluster', 'diagram', 'comparison', 'timeline', 'notes'])
export type ActivityTarget = z.infer<typeof ActivityTarget>

export const Activity = z.object({
  id: z.string(),
  /** meeting time it happened at (ms since start), to place it in the transcript */
  atMs: z.number(),
  text: z.string(),
  target: ActivityTarget,
  /** what it touched (cluster id, diagram node ids, note ids…), so the board can point at it */
  refs: z.array(z.string()).default([]),
})
export type Activity = z.infer<typeof Activity>

// ── Teammate ────────────────────────────────────────────────────────────────

/**
 * What Claude says as a teammate, in the panel next to the transcript:
 *   idea    a fix or an option the group hasn't considered
 *   risk    something that could go wrong with what they're about to do
 *   fact    a looked-up answer to a question that came up (with sources)
 *   answer  a reply to someone who asked Claude directly
 */
export const SuggestionKind = z.enum(['idea', 'risk', 'fact', 'answer'])
export type SuggestionKind = z.infer<typeof SuggestionKind>

export const Source = z.object({ title: z.string(), url: z.string() })
export type Source = z.infer<typeof Source>

export const Suggestion = z.object({
  id: z.string(),
  kind: SuggestionKind,
  /** a few words, shown in bold */
  title: z.string(),
  /** one to three short sentences */
  text: z.string(),
  /** web pages it read for this (only ones it actually found) */
  sources: z.array(Source).default([]),
  /** the transcript lines it's responding to */
  segmentIds: z.array(z.string()).default([]),
  /** when someone asked directly: who and what */
  askedBy: z.string().optional(),
  asked: z.string().optional(),
  /** meeting time it happened at (ms since start), to place it in the transcript */
  atMs: z.number(),
  createdAt: z.number(),
})
export type Suggestion = z.infer<typeof Suggestion>

/** What the teammate is doing right now (shown under the transcript). */
export const HelperState = z.enum(['idle', 'thinking', 'searching'])
export type HelperState = z.infer<typeof HelperState>

// ── Room ────────────────────────────────────────────────────────────────────

export const AgentStatus = z.enum(['joining', 'listening', 'thinking', 'drawing', 'ended'])
export type AgentStatus = z.infer<typeof AgentStatus>

export const MeetingSourceKind = z.enum(['mock', 'vexa', 'recall'])
export type MeetingSourceKind = z.infer<typeof MeetingSourceKind>

export const Room = z.object({
  id: z.string(),
  title: z.string(),
  meetingUrl: z.string().optional(),
  source: MeetingSourceKind,
  /** live = Claude; scripted = a replayed agent run (mock meetings without an API key) */
  agent: z.enum(['live', 'scripted']),
  status: AgentStatus,
  /** what the meeting bot is up to while it isn't in the call yet (e.g. Meet turned it away) */
  notice: z.string().optional(),
  participants: z.array(z.string()),
  segments: z.array(TranscriptSegment),
  notes: z.array(Note),
  board: Board,
  activity: z.array(Activity),
  suggestions: z.array(Suggestion).default([]),
  helper: HelperState.default('idle'),
  createdAt: z.number(),
})
export type Room = z.infer<typeof Room>

/** One past or live meeting in the list on the home page. */
export const RoomSummary = z.object({
  id: z.string(),
  title: z.string(),
  source: MeetingSourceKind,
  status: AgentStatus,
  createdAt: z.number(),
  /** how far the transcript got (ms) */
  durationMs: z.number(),
  participants: z.array(z.string()),
  /** what was discussed, in order */
  topics: z.array(z.string()),
  notes: z.number(),
  decisions: z.number(),
  actions: z.number(),
})
export type RoomSummary = z.infer<typeof RoomSummary>

// ── Events streamed to the board (SSE) ──────────────────────────────────────

export type RoomEvent =
  | { type: 'snapshot'; room: Room }
  | { type: 'segment'; segment: TranscriptSegment }
  | { type: 'note'; note: Note }
  | { type: 'board'; board: Board }
  | { type: 'activity'; activity: Activity }
  | { type: 'suggestion'; suggestion: Suggestion }
  | { type: 'helper'; helper: HelperState }
  | { type: 'status'; status: AgentStatus }
  | { type: 'notice'; notice?: string }
  | { type: 'participants'; participants: string[] }

// ── HTTP API ────────────────────────────────────────────────────────────────

export const CreateRoomBody = z.object({
  /** Google Meet URL. Optional for the mock source. */
  meetingUrl: z.string().url().optional(),
  source: MeetingSourceKind.default('mock'),
  title: z.string().default('Untitled meeting'),
  /** mock only: which script in apps/agent/scripts to replay */
  script: z.string().optional(),
  /** mock only: playback speed multiplier */
  speed: z.number().positive().optional(),
  /** mock only: force the scripted agent even when an API key is set */
  agent: z.enum(['live', 'scripted']).optional(),
})
export type CreateRoomBody = z.infer<typeof CreateRoomBody>

export const AskBody = z.object({
  text: z.string().min(1),
  from: z.string().default('Board'),
  /** what the person selected on the whiteboard when they asked ("about this") */
  selection: z.array(z.string()).max(40).optional(),
})
export type AskBody = z.infer<typeof AskBody>

// ── team password ────────────────────────────────────────────────────────────

/** Cookie set after someone enters the team password (TEAM_PASSWORD). */
export const SESSION_COOKIE = 'openroom_session'

/**
 * The cookie's value: a hash of the team password, so the web app and the
 * agent (which checks the whiteboard socket) agree without sharing more than
 * the password. Changing TEAM_PASSWORD signs everyone out.
 */
export async function sessionToken(password: string) {
  const bytes = new TextEncoder().encode(`openroom:${password}`)
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
}

/** Read one cookie from a Cookie header. */
export function readCookie(header: string | null | undefined, name: string) {
  for (const part of (header ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k === name) return decodeURIComponent(v.join('='))
  }
  return undefined
}
