/**
 * A question someone put to Claude: typed in the board's "Ask Claude" box, or
 * said out loud ("Claude, …"). Each one is queued by id and answered in order;
 * it leaves the queue only once a run with it succeeded.
 */
export type Ask = {
  id: string
  from: string
  text: string
  /** said out loud in the call (the answer also goes in the call's chat) */
  spoken: boolean
  /** the current text of what they selected on the board, if anything */
  selection?: string[]
  /** failed runs so far */
  attempts: number
}
