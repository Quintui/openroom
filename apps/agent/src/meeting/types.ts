import type { TranscriptSegment } from '@openroom/shared'

/**
 * Everything openroom needs from a meeting: a transcript coming in, and one way
 * to post a message in the call's chat. Each backend (mock, Vexa, Recall)
 * implements this, so the rest of the app doesn't care how the bot got in.
 */
export interface MeetingSource {
  /** Join the call (or start replaying) and begin emitting segments. */
  start(): Promise<void>
  /** Post a message in the meeting chat (used once, for the board link). */
  postChat(text: string): Promise<void>
  /** Leave the call. */
  stop(): Promise<void>
}

export interface MeetingCallbacks {
  onSegment(segment: TranscriptSegment): void
  onJoined(): void
  /** a short line on why the bot isn't in yet; undefined clears it */
  onNotice?(notice: string | undefined): void
  onEnded(): void
}
