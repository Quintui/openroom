import { Agent } from '@mastra/core/agent'
import { z } from 'zod'
import { NoteKind } from '@openroom/shared'

/**
 * Fast loop. Runs on every finished sentence with a small window of context and
 * returns zero or more notes. Most of the time the right answer is nothing.
 */
export const highlighter = new Agent({
  id: 'highlighter',
  name: 'Highlighter',
  model: 'anthropic/claude-haiku-5-5',
  instructions: `
You listen to a live meeting transcript and take notes, as it happens.

You get recent transcript segments (with ids and speakers), the newest segment to
judge, and the notes taken so far. Return notes ONLY for the newest segment:

- decision: the group agreed on something ("let's go with…", "agreed", "we'll…")
- action: someone will do something. owner = the person's name; due = when, as
  said ("Dec 8", "Thursday"), if they said it
- question: an open question nobody answered yet
- number: a figure that matters (a metric, threshold, budget, count, date range).
  value = the figure as said ("40%", "5 minutes"), text = what it measures

Rules:
- Return an empty list for small talk, filler, repetition, or anything already noted.
- quote must be copied exactly from the newest segment (the words to underline), max ~12 words.
- text is a short rewrite (max ~8 words), no trailing period.
- Be strict. A good meeting yields maybe one note per minute.
`,
})

export const HighlighterOutput = z.object({
  items: z.array(
    z.object({
      kind: NoteKind,
      text: z.string(),
      owner: z.string().optional(),
      due: z.string().optional(),
      value: z.string().optional(),
      quote: z.string(),
    }),
  ),
})
export type HighlighterOutput = z.infer<typeof HighlighterOutput>
