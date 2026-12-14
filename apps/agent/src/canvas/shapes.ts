import type { TLRichText } from '@tldraw/tlschema'
import type { Note } from '@openroom/shared'
import type { ItemPlan } from './plan.ts'

/**
 * Plan item → tldraw shape props. There's no editor on the server to fill in
 * defaults, so every prop is spelled out (the store validates them).
 *
 * `props` are what Claude owns; `initial` are the rest, only written when the
 * shape is created (the browsers adjust some of them, e.g. a sticky's growY).
 */

type Line = { text: string; bold?: boolean }

export function rich(lines: Line[]): TLRichText {
  return {
    type: 'doc',
    content: lines.map(l => ({
      type: 'paragraph',
      ...(l.text ? { content: [{ type: 'text', text: l.text, ...(l.bold ? { marks: [{ type: 'bold' }] } : {}) }] } : {}),
    })),
  } as TLRichText
}

export const STICKY_COLOR = {
  idea: 'yellow',
  decision: 'light-green',
  action: 'light-blue',
  question: 'light-violet',
  number: 'grey',
} as const satisfies Record<Note['kind'], string>

function stickyLines(n: Note, speaker?: string): Line[] {
  const by = speaker ? [{ text: '' }, { text: `— ${speaker}` }] : []
  switch (n.kind) {
    case 'idea':
      return [{ text: n.text }, ...by]
    case 'decision':
      return [{ text: 'Decided', bold: true }, { text: n.text }, ...by]
    case 'action':
      return [
        { text: n.owner ? `${n.owner}${n.due ? ` · ${n.due}` : ''}` : 'Action', bold: true },
        { text: n.text },
      ]
    case 'question':
      return n.answer
        ? [{ text: 'Answered', bold: true }, { text: n.text }, { text: `→ ${n.answer.text}` }]
        : [{ text: 'Open question', bold: true }, { text: n.text }, ...by]
    case 'number':
      return [{ text: n.value ?? '', bold: true }, { text: n.text }]
  }
}

/** One-line description of an item, sent to Claude when someone asks about a selection. */
function descOf(it: Exclude<ItemPlan, { kind: 'arrow' }>) {
  if (it.kind === 'sticky') {
    const n = it.note
    return `sticky ${n.id} (${n.kind}): ${n.value ? `${n.value} ` : ''}${n.text}${n.owner ? `, owner ${n.owner}` : ''}`
  }
  if (it.kind === 'label') return `label: ${it.text}`
  return `${it.ref}: ${it.text.lines.map(l => l.text).join(' · ')}`
}

export type ShapeSpec = {
  type: 'note' | 'text' | 'geo'
  meta: Record<string, unknown>
  props: Record<string, unknown>
  initial: Record<string, unknown>
}

export function describe(it: Exclude<ItemPlan, { kind: 'arrow' }>): ShapeSpec {
  const desc = descOf(it)
  switch (it.kind) {
    case 'sticky':
      return {
        type: 'note',
        meta: { or: true, ref: it.note.id, segmentIds: [it.note.segmentId], noteId: it.note.id, desc },
        props: {
          color: STICKY_COLOR[it.note.kind],
          labelColor: 'black',
          size: 's',
          font: 'sans',
          align: 'start',
          verticalAlign: 'start',
          richText: rich(stickyLines(it.note, it.speaker)),
        },
        initial: { fontSizeAdjustment: 1, growY: 0, url: '', scale: 1, textLastEditedBy: null },
      }
    case 'label':
      return {
        type: 'text',
        meta: { or: true, ref: '', desc },
        props: {
          color: 'grey',
          size: 's',
          font: 'sans',
          textAlign: 'start',
          autoSize: false,
          w: it.w,
          richText: rich([{ text: it.text, bold: true }]),
        },
        initial: { scale: 1 },
      }
    case 'geo':
      return {
        type: 'geo',
        meta: { or: true, ref: it.ref, segmentIds: it.segmentIds, desc },
        props: {
          geo: it.geo,
          w: it.w,
          h: it.h,
          color: it.color,
          labelColor: 'black',
          fill: it.fill,
          dash: it.dash,
          size: 's',
          font: 'sans',
          align: 'middle',
          verticalAlign: 'middle',
          richText: rich(it.text.lines),
        },
        initial: { url: '', growY: 0, scale: 1, flipX: false, flipY: false },
      }
  }
}

export function arrowProps(label?: string) {
  return {
    props: {
      kind: 'elbow',
      color: 'grey',
      labelColor: 'grey',
      size: 's',
      font: 'sans',
      richText: rich([{ text: label ?? '' }]),
    },
    initial: {
      fill: 'none',
      dash: 'solid',
      arrowheadStart: 'none',
      arrowheadEnd: 'arrow',
      start: { x: 0, y: 0 },
      end: { x: 100, y: 0 },
      bend: 0,
      labelPosition: 0.5,
      scale: 1,
      elbowMidPoint: 0.5,
    },
  }
}
