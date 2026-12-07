import { z } from 'zod'

/**
 * The contract between the agent server and the board.
 *
 * The agent never draws pixels. It works on a small semantic board (nodes + edges)
 * and a rail of extracted items. The web app renders that model with tldraw.
 * Every item keeps the id of the transcript segment that caused it, so the board
 * can jump from a sticky note back to the exact sentence.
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

// ── Rail (fast loop output) ─────────────────────────────────────────────────

export const RailKind = z.enum(['highlight', 'decision', 'action', 'question'])
export type RailKind = z.infer<typeof RailKind>

export const RailItem = z.object({
  id: z.string(),
  kind: RailKind,
  text: z.string(),
  /** only for actions */
  owner: z.string().optional(),
  /** the segment this came from (provenance) */
  segmentId: z.string(),
  /** the exact words inside that segment to underline */
  quote: z.string(),
  createdAt: z.number(),
})
export type RailItem = z.infer<typeof RailItem>

// ── Board (slow loop output) ────────────────────────────────────────────────

export const NodeKind = z.enum(['box', 'note', 'decision', 'person', 'risk'])
export type NodeKind = z.infer<typeof NodeKind>

export const BoardNode = z.object({
  id: z.string(),
  label: z.string(),
  kind: NodeKind,
  /** optional group / lane the node belongs to */
  group: z.string().optional(),
  /** provenance: segment ids that support this node */
  segmentIds: z.array(z.string()).default([]),
  /** layout, filled in by the server */
  x: z.number().optional(),
  y: z.number().optional(),
})
export type BoardNode = z.infer<typeof BoardNode>

export const BoardEdge = z.object({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  label: z.string().optional(),
})
export type BoardEdge = z.infer<typeof BoardEdge>

export const Board = z.object({
  title: z.string(),
  nodes: z.array(BoardNode),
  edges: z.array(BoardEdge),
})
export type Board = z.infer<typeof Board>

// ── Room ────────────────────────────────────────────────────────────────────

export const AgentStatus = z.enum(['joining', 'listening', 'thinking', 'drawing', 'ended'])
export type AgentStatus = z.infer<typeof AgentStatus>

export const Room = z.object({
  id: z.string(),
  title: z.string(),
  meetingUrl: z.string().optional(),
  source: z.enum(['mock', 'vexa', 'recall']),
  status: AgentStatus,
  participants: z.array(z.string()),
  segments: z.array(TranscriptSegment),
  rail: z.array(RailItem),
  board: Board,
  createdAt: z.number(),
})
export type Room = z.infer<typeof Room>

// ── Events streamed to the board (SSE) ──────────────────────────────────────

export type RoomEvent =
  | { type: 'snapshot'; room: Room }
  | { type: 'segment'; segment: TranscriptSegment }
  | { type: 'rail'; item: RailItem }
  | { type: 'board'; board: Board }
  | { type: 'status'; status: AgentStatus }
  | { type: 'participants'; participants: string[] }

// ── HTTP API ────────────────────────────────────────────────────────────────

export const CreateRoomBody = z.object({
  /** Google Meet URL. Optional for the mock source. */
  meetingUrl: z.string().url().optional(),
  source: z.enum(['mock', 'vexa', 'recall']).default('mock'),
  title: z.string().default('Untitled meeting'),
  /** mock only: which script in apps/agent/scripts to replay */
  script: z.string().optional(),
  /** mock only: playback speed multiplier */
  speed: z.number().positive().optional(),
})
export type CreateRoomBody = z.infer<typeof CreateRoomBody>

export const AskBody = z.object({
  text: z.string().min(1),
  from: z.string().default('Board'),
})
export type AskBody = z.infer<typeof AskBody>
