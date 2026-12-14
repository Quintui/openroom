/**
 * Conventions for Claude's stickies that the agent (which draws them) and the
 * browser (which finds and colours them) must agree on, kept in one place.
 */

/** Note kinds, as in index.ts (repeated here so this file has no imports). */
type Kind = 'idea' | 'decision' | 'action' | 'question' | 'number'

/**
 * The key of a note's sticky on the canvas. tldraw's shape id is
 * `createShapeId(noteShapeKey(id))`, i.e. "shape:note:<id>": the agent's plan
 * and the browser's "show on the board" both build it this way.
 */
export const noteShapeKey = (noteId: string) => `note:${noteId}`

/**
 * Sticky colours per kind: the tldraw colour name the agent writes on the
 * shape, and the paper colour the browser paints that name with (and shows in
 * the colour legend).
 */
export const NOTE_COLOR = {
  idea: { tldraw: 'yellow', paper: '#ffe695' },
  decision: { tldraw: 'light-green', paper: '#bcebd7' },
  action: { tldraw: 'light-blue', paper: '#c4e1ff' },
  question: { tldraw: 'light-violet', paper: '#ded1ff' },
  number: { tldraw: 'grey', paper: '#ebe7df' },
} as const satisfies Record<Kind, { tldraw: string; paper: string }>
