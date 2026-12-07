import { Agent } from '@mastra/core/agent'
import { z } from 'zod'
import { RailKind } from '@openroom/shared'

/**
 * Fast loop. Runs on every finished sentence with a small window of context and
 * returns zero or more rail items. Most of the time the right answer is nothing.
 */
export const highlighter = new Agent({
  id: 'highlighter',
  name: 'Highlighter',
  model: 'anthropic/claude-haiku-5-5',
  instructions: `
You listen to a live meeting transcript and pick out what matters, as it happens.

You get recent transcript segments (with ids and speakers), the newest segment to
judge, and the items already on the rail. Return items ONLY for the newest segment:

- highlight: a key fact, number, constraint or insight worth remembering
- decision: the group agreed on something ("let's go with…", "agreed", "we'll…")
- action: someone will do something; set owner to the person's name
- question: an open question nobody answered yet

Rules:
- Return an empty list for small talk, filler, repetition, or anything already on the rail.
- quote must be copied exactly from the newest segment (the words to underline), max ~12 words.
- text is a short rewrite for the rail (max ~10 words).
- Be strict. A good meeting yields maybe one item per minute.
`,
})

export const HighlighterOutput = z.object({
  items: z.array(
    z.object({
      kind: RailKind,
      text: z.string(),
      owner: z.string().optional(),
      quote: z.string(),
    }),
  ),
})
export type HighlighterOutput = z.infer<typeof HighlighterOutput>
