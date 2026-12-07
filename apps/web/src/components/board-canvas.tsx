'use client'

import { useEffect, useRef } from 'react'
import {
  createShapeId,
  EASINGS,
  type Editor,
  type TLShapeId,
  Tldraw,
  toRichText,
} from 'tldraw'
import 'tldraw/tldraw.css'
import type { Board, BoardNode } from '@openroom/shared'

/**
 * Renders the semantic board with tldraw. The agent owns the content; this
 * component only diffs it onto the canvas: new nodes fade in, moved nodes
 * glide to their new spot (ELK layout from the server), removed ones go.
 * People can still draw on the canvas around it.
 */

const W = 220
const H = 96

const nodeShapeId = (id: string) => createShapeId(`node:${id}`)
const edgeShapeId = (id: string) => createShapeId(`edge:${id}`)

const style: Record<BoardNode['kind'], { geo: 'rectangle' | 'ellipse' | 'diamond'; color: 'black' | 'blue' | 'green' | 'red' | 'grey' }> = {
  box: { geo: 'rectangle', color: 'black' },
  note: { geo: 'rectangle', color: 'grey' },
  decision: { geo: 'diamond', color: 'blue' },
  person: { geo: 'ellipse', color: 'blue' },
  risk: { geo: 'rectangle', color: 'red' },
}

function sync(editor: Editor, board: Board) {
  const wantNodes = new Set(board.nodes.map(n => nodeShapeId(n.id)))
  const wantEdges = new Set(board.edges.map(e => edgeShapeId(e.id)))
  let changed = false

  editor.run(() => {
    // remove what the agent removed (only our own shapes, never people's drawings)
    const stale = editor
      .getCurrentPageShapes()
      .filter(s => s.meta.openroom && !wantNodes.has(s.id) && !wantEdges.has(s.id))
      .map(s => s.id)
    if (stale.length) {
      editor.deleteShapes(stale)
      changed = true
    }

    for (const node of board.nodes) {
      const id = nodeShapeId(node.id)
      const { geo, color } = style[node.kind]
      const x = node.x ?? 0
      const y = node.y ?? 0
      const existing = editor.getShape(id)
      if (!existing) {
        editor.createShape({
          id,
          type: 'geo',
          x,
          y,
          opacity: 0,
          meta: { openroom: true, segmentIds: node.segmentIds },
          props: {
            geo,
            w: W,
            h: H,
            color,
            labelColor: 'black',
            fill: node.kind === 'note' ? 'semi' : 'none',
            dash: 'solid',
            size: 'm',
            font: 'sans',
            richText: toRichText(node.label),
          },
        })
        editor.animateShape(
          { id, type: 'geo', opacity: 1 },
          { animation: { duration: 260, easing: EASINGS.easeOutCubic } },
        )
        changed = true
      } else {
        editor.updateShape({
          id,
          type: 'geo',
          meta: { openroom: true, segmentIds: node.segmentIds },
          props: { geo, color, richText: toRichText(node.label) },
        })
        if (existing.x !== x || existing.y !== y || existing.opacity < 1) {
          editor.animateShape(
            // opacity too: a move can cut the fade-in short and leave the node dim
            { id, type: 'geo', x, y, opacity: 1 },
            { animation: { duration: 500, easing: EASINGS.easeInOutCubic } },
          )
          changed = true
        }
      }
    }

    for (const edge of board.edges) {
      const id = edgeShapeId(edge.id)
      const from = nodeShapeId(edge.from)
      const to = nodeShapeId(edge.to)
      if (!editor.getShape(from) || !editor.getShape(to)) continue
      if (editor.getShape(id)) {
        editor.updateShape({ id, type: 'arrow', props: { richText: toRichText(edge.label ?? '') } })
        continue
      }
      editor.createShape({
        id,
        type: 'arrow',
        meta: { openroom: true },
        props: { color: 'grey', size: 's', font: 'sans', richText: toRichText(edge.label ?? '') },
      })
      bind(editor, id, from, 'start')
      bind(editor, id, to, 'end')
      changed = true
    }
  })

  if (!changed) return
  // a later sync can cancel a fade-in halfway; make sure every shape ends visible
  setTimeout(() => {
    const dim = editor.getCurrentPageShapes().filter(s => s.meta.openroom && s.opacity < 1)
    if (dim.length) editor.updateShapes(dim.map(s => ({ id: s.id, type: s.type, opacity: 1 })))
  }, 900)
  const bounds = editor.getCurrentPageBounds()
  // fit the board, but never past 80%: a small board shouldn't fill the screen
  if (bounds) editor.zoomToBounds(bounds, { targetZoom: 0.8, inset: 64, animation: { duration: 600 } })
}

function bind(editor: Editor, arrow: TLShapeId, target: TLShapeId, terminal: 'start' | 'end') {
  editor.createBinding({
    type: 'arrow',
    fromId: arrow,
    toId: target,
    props: { terminal, normalizedAnchor: { x: 0.5, y: 0.5 }, isPrecise: false, isExact: false },
  })
}

export default function BoardCanvas({
  board,
  onSelectNode,
}: {
  board: Board
  onSelectNode?: (segmentIds: string[]) => void
}) {
  const editorRef = useRef<Editor | null>(null)

  useEffect(() => {
    if (editorRef.current) sync(editorRef.current, board)
  }, [board])

  return (
    <div className="or-canvas">
      <Tldraw
        licenseKey={process.env.NEXT_PUBLIC_TLDRAW_LICENSE_KEY}
        hideUi
        onMount={editor => {
          editorRef.current = editor
          editor.user.updateUserPreferences({ colorScheme: 'light' })
          sync(editor, board)
          // clicking an agent-made shape jumps the transcript to where it came from
          let last: TLShapeId | undefined
          return editor.store.listen(
            () => {
              const selected = editor.getOnlySelectedShape()
              if (selected?.id === last) return
              last = selected?.id
              const ids = selected?.meta.segmentIds
              if (Array.isArray(ids)) onSelectNode?.(ids as string[])
            },
            { scope: 'session' },
          )
        }}
      />
    </div>
  )
}
