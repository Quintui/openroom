/**
 * A request someone put to Claude: typed in the board's "Ask Claude" box, or
 * said out loud ("Claude, …"). It goes to one agent: a change to the board to
 * the board agent, a question to the teammate (the highlighter or, for typed
 * ones, a quick classification decides; see loops/highlighter.ts). Each agent
 * answers its asks in order, and an ask leaves the queue only once a run with
 * it succeeded.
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
  /** when it was asked (ms epoch), to log how long it waited */
  createdAt: number
}
