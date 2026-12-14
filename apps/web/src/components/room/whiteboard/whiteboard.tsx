'use client'

import { createContext, useContext, useEffect, useEffectEvent, useRef, useState } from 'react'
import {
  Box,
  createShapeId,
  createUserId,
  EASINGS,
  stopEventPropagation,
  Tldraw,
  useEditor,
  useValue,
  type Editor,
  type TLAssetStore,
  type TLComponents,
  type TLShapeId,
  type TLTheme,
} from 'tldraw'
import { useSync } from '@tldraw/sync'
import 'tldraw/tldraw.css'
import { ArrowUp, Sparkles } from 'lucide-react'
import type { Room } from '@openroom/shared'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { askClaude } from '@/lib/use-room'
import { cn } from '@/lib/utils'
import { useFocus, type BoardTarget } from '../focus'
import { PAPER } from '../board-summary'
import { BoardChrome } from './chrome'
import { ClaudeMarker } from './marker'

/**
 * The shared whiteboard: one tldraw sync room per meeting, served by the agent
 * (apps/agent/src/canvas). Everyone in the meeting edits the same canvas live,
 * and Claude is just another collaborator on it: its own cursor and name, its
 * own selection, a "thinking…" bubble. It draws the notes, clusters, diagram,
 * options and timeline as ordinary shapes that anyone can drag, edit or delete.
 * Around the canvas sits the shadcn chrome (chrome.tsx).
 *
 * In this browser:
 *   - the camera follows Claude (tldraw's own "follow user") unless you're
 *     looking around by hand
 *   - hovering a sticky lights up its words in the transcript (and back)
 *   - select anything and ask Claude about it
 */

export const CLAUDE = createUserId('claude')
/** The whiteboard socket, on this same origin (next.config.ts forwards /sync to the agent). */
const syncUrl = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/sync`

export const noteShapeId = (noteId: string) => createShapeId(`note:${noteId}`)

type Ctx = { room: Room; marker: ClaudeMarker }
const WhiteboardContext = createContext<Ctx | null>(null)
const useWhiteboard = () => useContext(WhiteboardContext)!

/** Images people drop on the board travel inside the document (fine for a meeting's worth). */
const assets: TLAssetStore = {
  upload: async (_asset, file) => ({
    src: await new Promise<string>((resolve, reject) => {
      const r = new FileReader()
      r.onload = () => resolve(r.result as string)
      r.onerror = reject
      r.readAsDataURL(file)
    }),
  }),
  resolve: asset => asset.props.src,
}

export default function Whiteboard({ room, onAsk }: { room: Room; onAsk: () => void }): React.JSX.Element {
  const [editor, setEditor] = useState<Editor | null>(null)
  const marker = useRef(new ClaudeMarker()).current
  const focus = useFocus()
  const store = useSync({ uri: `${syncUrl()}/connect/${room.id}`, assets })
  const empty: boolean = useValue('empty', (): boolean => !editor?.getCurrentPageShapes().length, [editor])

  // opening the board mid-meeting: show everything; after that, follow Claude
  useAutoFollow(editor, focus)

  // let the rest of the page point at things on the board
  useEffect(() => {
    if (!editor) return
    focus.boardApi.current = {
      reveal: (t: BoardTarget) => {
        const bounds = boundsOf(editor, idsFor(editor, t))
        if (!bounds) return
        focus.touchBoard()
        editor.stopFollowingUser()
        cameraTo(editor, bounds)
        marker.point(bounds)
      },
      rectOf: noteId => {
        const b = editor.getShapePageBounds(noteShapeId(noteId))
        if (!b) return null
        const tl = editor.pageToScreen(b.point)
        const z = editor.getZoomLevel()
        return new DOMRect(tl.x, tl.y, b.w * z, b.h * z)
      },
    }
    return () => {
      focus.boardApi.current = null
    }
  }, [editor, focus, marker])

  const touch = () => {
    focus.touchBoard()
  }

  return (
    <WhiteboardContext.Provider value={{ room, marker }}>
      <main className="@container relative isolate min-h-0 min-w-0 flex-1 overflow-hidden bg-paper" onWheelCapture={touch} onPointerDownCapture={touch}>
        {store.status === 'error' ? (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
            Couldn&apos;t reach the whiteboard. Is the agent running?
          </div>
        ) : store.status === 'loading' ? (
          <div className="canvas-dots absolute inset-0" />
        ) : (
          <div className="openroom-canvas absolute inset-0">
            <Tldraw
              store={store.store}
              licenseKey={process.env.NEXT_PUBLIC_TLDRAW_LICENSE_KEY}
              hideUi
              colorScheme="light"
              components={components}
              onMount={ed => {
                setupEditor(ed)
                setEditor(ed)
                // handy in the console while developing
                if (process.env.NODE_ENV === 'development') Object.assign(window, { editor: ed })
                return linkToTranscript(ed, focus)
              }}
            />
          </div>
        )}
        {editor && store.status === 'synced-remote' && <BoardChrome editor={editor} room={room} empty={empty} onAsk={onAsk} />}
      </main>
    </WhiteboardContext.Provider>
  )
}

/**
 * Follow Claude around the board, the way you'd follow a colleague in any
 * multiplayer canvas. Panning or zooming stops it (tldraw does that); it picks
 * up again the next time Claude draws something, unless you touched the board
 * in the last few seconds.
 */
function useAutoFollow(editor: Editor | null, focus: ReturnType<typeof useFocus>) {
  // Read `focus` through an effect event: its value changes on every tab
  // switch and hover, and re-running the effect would fit the whole board
  // again, undoing a reveal that is still animating.
  const following = useEffectEvent((): boolean => focus.following())
  useEffect(() => {
    if (!editor) return
    let lastCamera: string | null = null
    let fitted = false
    const t = setInterval(() => {
      const claude = editor.getCollaborators().find(c => c.userId === CLAUDE)
      if (!fitted && editor.getCurrentPageShapes().length) {
        fitted = true
        fitAll(editor, false)
      }
      if (!claude?.camera) return
      const cam = JSON.stringify(claude.camera)
      const moved = lastCamera !== null && cam !== lastCamera
      lastCamera = cam
      if (moved && following() && editor.getInstanceState().followingUserId !== CLAUDE) {
        editor.startFollowingUser(CLAUDE)
      }
    }, 400)
    return () => clearInterval(t)
  }, [editor])
}

// ── editor setup ────────────────────────────────────────────────────────────

const SANS = 'var(--font-geist-sans), ui-sans-serif, system-ui, sans-serif'

/** The canvas in openroom's theme: Geist, soft sticky colours, a dotted grid. */
function setupEditor(editor: Editor) {
  const base = editor.getCurrentTheme()
  const light = base.colors.light
  const note = (k: keyof typeof light, fill: string) => {
    const c = light[k]
    return typeof c === 'object' ? { ...c, noteFill: fill, noteText: '#1f1e1c' } : c
  }
  const theme: TLTheme = {
    ...base,
    fonts: { ...base.fonts, sans: { fontFamily: SANS } },
    colors: {
      ...base.colors,
      light: {
        ...light,
        background: '#f8f7f4',
        text: '#1f1e1c',
        yellow: note('yellow', PAPER.idea),
        'light-green': note('light-green', PAPER.decision),
        'light-blue': note('light-blue', PAPER.action),
        'light-violet': note('light-violet', PAPER.question),
        grey: note('grey', PAPER.number),
        blue: { ...light.blue, solid: '#3a3834', semi: '#f1efea', frameHeadingStroke: '#3a3834', frameText: '#1f1e1c' },
      } as TLTheme['colors']['light'],
    },
  }
  editor.updateTheme(theme)
  editor.updateInstanceState({ isGridMode: true })
}

/** Hovering or selecting something on the board points at where it was said in the transcript. */
function linkToTranscript(editor: Editor, focus: ReturnType<typeof useFocus>) {
  let hovered: string | null = null
  let selected: string | null = null
  const offSession = editor.store.listen(
    () => {
      const h = editor.getHoveredShapeId()
      if (h !== hovered) {
        hovered = h
        const meta = h ? editor.getShape(h)?.meta : undefined
        const segs = Array.isArray(meta?.segmentIds) ? (meta.segmentIds as string[]) : null
        focus.setFocus(segs ? { segmentIds: segs, noteId: (meta?.noteId as string) || undefined } : null)
      }
      const s = editor.getOnlySelectedShapeId()
      if (s !== selected) {
        selected = s
        const segs = s ? editor.getShape(s)?.meta.segmentIds : undefined
        if (Array.isArray(segs) && typeof segs[0] === 'string') focus.revealSegment(segs[0])
      }
    },
    { scope: 'session' },
  )
  return offSession
}

// ── camera ──────────────────────────────────────────────────────────────────

function boundsOf(editor: Editor, ids: TLShapeId[]) {
  const boxes = ids.map(id => editor.getShapePageBounds(id)).filter((b): b is Box => !!b)
  return boxes.length ? Box.Common(boxes) : null
}

/** Shape ids for refs (note ids, node ids, cluster ids…) or a whole region. */
function idsFor(editor: Editor, t: BoardTarget): TLShapeId[] {
  const shapes = editor.getCurrentPageShapes().filter(s => s.meta.or)
  const refs = new Set(t.refs ?? [])
  if (refs.size) {
    const exact = shapes.filter(s => typeof s.meta.ref === 'string' && refs.has(s.meta.ref) && s.type !== 'arrow')
    if (exact.length) return exact.map(s => s.id)
    const frames = shapes.filter(s => s.type === 'frame' && (s.meta.refs as string[] | undefined)?.some(r => refs.has(r)))
    if (frames.length) return frames.map(s => s.id)
  }
  if (t.target) return shapes.filter(s => s.type === 'frame' && s.meta.target === t.target).map(s => s.id)
  return []
}

/** Leave space for the frame captions and the floating bottom controls. */
const CHROME_TOP: number = 20

/** Move the camera so `b` fills the free area (above the toolbar). */
function cameraTo(editor: Editor, b: Box, opts: { maxZoom?: number; animate?: boolean; margin?: number } = {}) {
  const { maxZoom = 1, animate = true, margin = 48 } = opts
  const vp = editor.getViewportScreenBounds()
  const freeW = vp.w - margin * 2
  const controls: number = vp.w < 680 ? 160 : vp.w < 890 ? 104 : 72
  const freeH: number = vp.h - CHROME_TOP - controls - margin * 2
  const z = Math.max(0.1, Math.min(maxZoom, freeW / b.w, freeH / b.h))
  // camera x/y: page point shown at the screen's top-left is (-x, -y)
  const left = (vp.w / z - b.w) / 2
  const top = (CHROME_TOP + margin) / z + (freeH / z - b.h) / 2
  editor.setCamera(
    { x: -b.x + left, y: -b.y + top, z },
    animate ? { animation: { duration: 800, easing: EASINGS.easeInOutCubic } } : undefined,
  )
}

export function fitAll(editor: Editor, animate = true) {
  const b = editor.getCurrentPageBounds()
  if (b) cameraTo(editor, b, { animate, margin: 32 })
}

// ── in front of the canvas ──────────────────────────────────────────────────

const components: TLComponents = {
  InFrontOfTheCanvas: () => (
    <>
      <SourceRing />
      <RevealRing />
      <SelectionAsk />
    </>
  ),
}

/** "Show me on the board" from the transcript or the outcomes: a short outline around it. */
function RevealRing() {
  const editor = useEditor()
  const { marker } = useWhiteboard()
  const ring = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let raf = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const t = marker.target
      if (!t || !ring.current) return
      const age = performance.now() - marker.pulseAt
      const a = editor.pageToViewport(t.point)
      const z = editor.getZoomLevel()
      const pad = 10
      Object.assign(ring.current.style, {
        transform: `translate(${a.x - pad}px, ${a.y - pad}px)`,
        width: `${t.w * z + pad * 2}px`,
        height: `${t.h * z + pad * 2}px`,
        opacity: String(age < 1400 ? 1 : Math.max(0, 1 - (age - 1400) / 600)),
      })
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [editor, marker])

  return (
    <div className="pointer-events-none absolute inset-0 z-[300] overflow-hidden">
      <div ref={ring} className="absolute top-0 left-0 rounded-xl border-2 border-claude opacity-0" />
    </div>
  )
}

/** Hovering words in the transcript outlines their sticky. */
function SourceRing() {
  const editor = useEditor()
  const { focus } = useFocus()
  const id = focus?.noteId ? noteShapeId(focus.noteId) : null
  const rect = useValue(
    'source ring',
    () => {
      if (!id) return null
      const b = editor.getShapePageBounds(id)
      if (!b) return null
      const p = editor.pageToViewport(b.point)
      const z = editor.getZoomLevel()
      return { x: p.x, y: p.y, w: b.w * z, h: b.h * z }
    },
    [editor, id],
  )
  if (!rect) return null
  return (
    <div
      className="pointer-events-none absolute z-[290] rounded-lg border-2 border-dashed border-claude"
      style={{ left: rect.x - 6, top: rect.y - 6, width: rect.w + 12, height: rect.h + 12 }}
    />
  )
}

/** Select anything (Claude's shapes or your own drawing) and ask Claude about it. */
function SelectionAsk() {
  const editor = useEditor()
  const { room } = useWhiteboard()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [sent, setSent] = useState(false)

  const ids = useValue('selection', () => editor.getSelectedShapeIds(), [editor])
  const idle = useValue('idle', () => editor.isIn('select.idle'), [editor])
  const at = useValue(
    'selection bounds',
    () => {
      const b = editor.getSelectionScreenBounds()
      if (!b) return null
      const c = editor.getContainer().getBoundingClientRect()
      return { x: b.midX - c.left, y: b.minY - c.top, width: c.width }
    },
    [editor],
  )
  const key = ids.join(',')
  useEffect(() => {
    setOpen(false)
    setText('')
    setSent(false)
  }, [key])

  if (!ids.length || !at || (!idle && !open)) return null

  const halfWidth: number = Math.min(open ? 180 : 100, at.width / 2 - 8)
  const left: number = Math.max(halfWidth + 8, Math.min(at.width - halfWidth - 8, at.x))
  const describe = () =>
    ids.map(id => {
      const s = editor.getShape(id)
      if (!s) return id
      if (typeof s.meta.desc === 'string') return s.meta.desc
      const own = editor.getShapeUtil(s).getText(s)
      return `${s.type} someone drew${own ? `: ${own}` : ''}`
    })

  const send = async () => {
    const q = text.trim()
    if (!q) return
    setSent(true)
    setOpen(false)
    setText('')
    await askClaude(room.id, q, describe()).catch(() => setSent(false))
  }

  return (
    <div
      className="pointer-events-auto absolute z-[400] -translate-x-1/2 -translate-y-full pb-3"
      style={{ left, top: Math.max(60, at.y) }}
      onPointerDown={stopEventPropagation}
      onWheel={stopEventPropagation}
    >
      {open ? (
        <form
          style={{ width: halfWidth * 2 }}
          className="animate-rise flex items-center gap-1 rounded-xl border bg-background p-1 pl-3 shadow-md"
          onSubmit={e => {
            e.preventDefault()
            void send()
          }}
        >
          <Sparkles className="size-4 shrink-0 text-claude" />
          <Input
            autoFocus
            aria-label="Ask about the selection"
            value={text}
            onChange={e => setText(e.target.value)}
            onKeyDown={e => {
              e.stopPropagation()
              if (e.key === 'Escape') setOpen(false)
            }}
            placeholder={ids.length > 1 ? `Ask about these ${ids.length}…` : 'Ask about this…'}
            className="h-8 border-0 bg-transparent px-1 shadow-none focus-visible:ring-0 dark:bg-transparent"
          />
          <Button type="submit" size="icon-sm" disabled={!text.trim()} aria-label="Ask Claude">
            <ArrowUp />
          </Button>
        </form>
      ) : (
        <Button
          variant="outline"
          size="sm"
          className={cn('animate-rise gap-1.5 rounded-full shadow-sm', sent && 'text-muted-foreground')}
          onClick={() => setOpen(true)}
        >
          <Sparkles className="text-claude" />
          {sent ? 'Asked Claude' : 'Ask Claude about this'}
        </Button>
      )}
    </div>
  )
}
