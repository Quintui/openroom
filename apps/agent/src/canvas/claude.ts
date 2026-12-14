import { atom, transact } from '@tldraw/state'
import { Store } from '@tldraw/store'
import { TLSyncClient, type TLPersistentClientSocket, type TLSocketRoom } from '@tldraw/sync-core'
import {
  createBindingId,
  createTLSchema,
  createUserId,
  InstancePresenceRecordType,
  type TLBinding,
  type TLInstancePresence,
  type TLPageId,
  type TLParentId,
  type TLRecord,
  type TLShape,
  type TLShapeId,
} from '@tldraw/tlschema'
import { getIndexAbove, type IndexKey } from '@tldraw/utils'
import type { AgentStatus, Room } from '@openroom/shared'
import { plan, STICKY, type FramePlan, type ItemPlan, type Plan, type Surroundings } from './plan.ts'
import { arrowProps, describe } from './shapes.ts'

/**
 * Claude, as just another collaborator on the shared tldraw canvas.
 *
 * It joins the room the same way a browser does (a TLSyncClient with its own
 * store and presence), only over an in-process socket instead of a WebSocket.
 * Everyone sees its cursor and name, what it has selected, and a "thinking…"
 * bubble; they can follow it like any other person ("Follow Claude").
 *
 * What it draws comes from the room: plan(room) says what should be on the
 * board, and Claude writes the difference as ordinary shapes. Claude owns the
 * content, people own the canvas:
 *
 *   - new shapes fade in, moved ones glide (a sticky Claude sorts flies there)
 *   - a shape someone dragged stays where they put it, unless Claude explicitly
 *     moves it into another frame
 *   - text someone edited stays until Claude changes that item
 *   - a shape someone deleted stays deleted
 *   - people's own drawings are never touched
 */

// TLSyncClient paces its pushes with requestAnimationFrame, which Node doesn't have
const g = globalThis as Record<string, unknown>
g.requestAnimationFrame ??= (cb: (t: number) => void) => setTimeout(() => cb(performance.now()), 16)
g.cancelAnimationFrame ??= (id: ReturnType<typeof setTimeout>) => clearTimeout(id)

const PAGE = 'page:page' as TLPageId
const COLOR = '#d97757'
/** Claude's "screen": what a follower's camera frames */
const SCREEN = { w: 1440, h: 860 }

const ease = {
  out: (t: number) => 1 - (1 - t) ** 3,
  inOut: (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
}
const FADE = { ms: 320, ease: ease.out }
const GLIDE = { ms: 520, ease: ease.inOut }
const FLY = { ms: 900, ease: ease.inOut }
/** how long an echo of Claude's own write can take to come back from the sync server */
const ECHO_MS = 3000

type Anim = {
  start: number
  ms: number
  ease: (t: number) => number
  from: Record<string, number>
  to: Record<string, number>
}

type Box = { x: number; y: number; w: number; h: number }

export const schema = createTLSchema()

/**
 * A person's shape's page box, from its props (there's no editor on the server
 * to measure text). Freehand strokes and arrows are skipped: people draw over
 * the board all the time, and those shouldn't push Claude's frames around.
 */
function roughBounds(s: TLShape): Box | null {
  const p = s.props as { w?: number; h?: number; growY?: number; scale?: number }
  const k = p.scale ?? 1
  switch (s.type) {
    case 'note':
      return { x: s.x, y: s.y, w: STICKY * k, h: (STICKY + (p.growY ?? 0)) * k }
    case 'text':
      return { x: s.x, y: s.y, w: (p.w ?? 200) * k, h: 60 * k }
    case 'geo':
    case 'frame':
    case 'image':
    case 'video':
    case 'embed':
    case 'bookmark':
      return p.w && p.h ? { x: s.x, y: s.y, w: p.w, h: p.h + (p.growY ?? 0) } : null
    default:
      return null
  }
}

export class ClaudeOnCanvas {
  readonly store = new Store<TLRecord, any>({ schema, props: { defaultName: '' } })
  private client: TLSyncClient<TLRecord>
  private loaded = false
  private pending: Room | null = null

  // what Claude wrote, to tell its changes from people's
  private written = new Map<TLShapeId, string>()
  private placed = new Map<TLShapeId, string>()
  /**
   * Where Claude has put each shape recently, mid-animation frames included. The
   * sync server echoes Claude's own writes back a beat late (while it rebases),
   * so an update that matches any of these is Claude's, not someone's drag.
   */
  private ours = new Map<TLShapeId, { parent: string; x: number; y: number; t: number }[]>()
  private pinned = new Set<TLShapeId>()
  private dismissed = new Set<TLShapeId>()
  private anims = new Map<TLShapeId, Anim>()
  private animTimer: ReturnType<typeof setInterval> | null = null

  // presence
  private presence = atom<TLInstancePresence | null>('claude presence', null)
  private cursor = { x: 0, y: 0 }
  private cursorGoal = { x: 0, y: 0 }
  private camera = { x: 0, y: 0, z: 1 }
  private chat = ''
  private selected: TLShapeId[] = []
  private clearSelection: ReturnType<typeof setTimeout> | null = null
  private presenceTimer: ReturnType<typeof setInterval>
  private lastPresence = 0

  constructor(socketRoom: TLSocketRoom<TLRecord>) {
    this.client = new TLSyncClient({
      store: this.store as any,
      socket: loopback(socketRoom, `claude-${Math.random().toString(36).slice(2)}`),
      presence: this.presence,
      presenceMode: atom('presence mode', 'full' as const),
      onLoad: () => {
        this.loaded = true
        if (this.pending) this.render(this.pending)
      },
      onSyncError: reason => console.error('[canvas] Claude lost the room:', reason),
    })

    // what people did to Claude's shapes
    this.store.listen(
      ({ changes }) => {
        for (const [, after] of Object.values(changes.updated)) {
          if (after.typeName !== 'shape') continue
          const s = after as TLShape
          if (!s.meta.or || s.type === 'arrow') continue
          if (this.isOurs(s)) continue
          // someone dragged it: leave it there
          this.anims.delete(s.id)
          this.pinned.add(s.id)
          this.remember(s)
        }
        for (const rec of Object.values(changes.removed)) {
          if (rec.typeName !== 'shape' || !(rec as TLShape).meta.or || this.store.has(rec.id)) continue
          this.anims.delete(rec.id as TLShapeId)
          this.dismissed.add(rec.id as TLShapeId)
        }
      },
      { source: 'remote', scope: 'document' },
    )

    this.presenceTimer = setInterval(() => this.tickPresence(), 33)
  }

  /** Draw the room's current state. Cheap to call often. */
  render(room: Room) {
    if (!this.loaded) {
      this.pending = room
      return
    }
    this.pending = null
    try {
      const p = plan(room, this.surroundings())
      const changed = this.apply(p)
      if (changed.length) this.lookAt(p, changed)
    } catch (err) {
      // a bad write shouldn't take the meeting down with it
      console.error('[canvas] Claude could not update the board:', err)
    }
  }

  setStatus(status: AgentStatus) {
    this.chat = status === 'thinking' ? 'thinking…' : status === 'drawing' ? 'drawing…' : ''
  }

  close() {
    clearInterval(this.presenceTimer)
    if (this.animTimer) clearInterval(this.animTimer)
    this.client.close()
  }

  // ── writing the plan ──────────────────────────────────────────────────────

  /** People's shapes on the page, and Claude's frames someone moved, for plan() to flow around. */
  private surroundings(): Surroundings {
    const obstacles: Surroundings['obstacles'] = []
    const pinned: Surroundings['pinned'] = new Map()
    for (const s of this.shapes()) {
      if (s.parentId !== PAGE) continue
      if (s.meta.or) {
        if (s.type === 'frame' && this.pinned.has(s.id)) {
          const p = s.props as { w: number; h: number }
          pinned.set(s.id, { x: s.x, y: s.y, w: p.w, h: p.h })
        }
        continue
      }
      const box = roughBounds(s)
      if (box) obstacles.push(box)
    }
    return { obstacles, pinned }
  }

  private remember(s: TLShape) {
    const now = Date.now()
    const recent = (this.ours.get(s.id) ?? []).filter(p => now - p.t < ECHO_MS)
    recent.push({ parent: s.parentId, x: s.x, y: s.y, t: now })
    this.ours.set(s.id, recent)
  }

  /** Is this position one Claude wrote (now or a moment ago)? */
  private isOurs(s: TLShape) {
    const now = Date.now()
    return (this.ours.get(s.id) ?? []).some(
      p => p.parent === s.parentId && Math.abs(p.x - s.x) < 0.5 && Math.abs(p.y - s.y) < 0.5 && (now - p.t < ECHO_MS || p === this.ours.get(s.id)!.at(-1)),
    )
  }

  private shapes() {
    return this.store.allRecords().filter((r): r is TLShape => r.typeName === 'shape')
  }

  private shape(id: TLShapeId) {
    return this.store.get(id) as TLShape | undefined
  }

  /** Put shapes, remembering where Claude put them. */
  private put(records: TLRecord[]) {
    for (const r of records) {
      if (r.typeName === 'shape') {
        const s = r as TLShape
        this.remember(s)
      }
    }
    this.store.put(records)
  }

  private nextIndex(parentId: TLParentId): IndexKey {
    let top: IndexKey | null = null
    for (const s of this.shapes()) if (s.parentId === parentId && (!top || s.index > top)) top = s.index
    return getIndexAbove(top)
  }

  /** Page position of a shape (frames aren't rotated, so it's a sum of offsets). */
  private pagePos(id: TLParentId): { x: number; y: number } {
    const s = this.store.get(id as TLShapeId) as TLRecord | undefined
    if (s?.typeName !== 'shape') return { x: 0, y: 0 }
    const p = this.pagePos(s.parentId)
    return { x: p.x + s.x, y: p.y + s.y }
  }

  /** Move a shape under a new parent without it jumping on screen. */
  private reparent(s: TLShape, parentId: TLParentId): TLShape {
    const abs = this.pagePos(s.id)
    const base = parentId === PAGE ? { x: 0, y: 0 } : this.pagePos(parentId)
    return { ...s, parentId, index: this.nextIndex(parentId), x: abs.x - base.x, y: abs.y - base.y }
  }

  private apply(p: Plan): TLShapeId[] {
    const changed: TLShapeId[] = []
    const want = new Set<TLShapeId>([...p.frames.map(f => f.id), ...p.items.map(i => i.id)])

    transact(() => {
      // what Claude took off the board (only its own shapes; never people's drawings)
      const stale = this.shapes().filter(s => s.meta.or && !want.has(s.id))
      if (stale.length) {
        const gone = new Set(stale.map(s => s.id))
        // a frame Claude removes takes its children with it: lift out what should survive
        const lifted = this.shapes()
          .filter(s => gone.has(s.parentId as TLShapeId) && !gone.has(s.id))
          .map(s => this.reparent(s, PAGE))
        if (lifted.length) this.put(lifted)
        const bindings = this.store
          .allRecords()
          .filter(r => r.typeName === 'binding' && (gone.has((r as TLBinding).fromId) || gone.has((r as TLBinding).toId)))
        this.store.remove([...bindings.map(b => b.id), ...gone])
        for (const id of gone) this.anims.delete(id)
      }

      for (const f of p.frames) this.syncFrame(f)
      for (const it of p.items) if (this.syncItem(it)) changed.push(it.id)
    })
    return changed
  }

  private syncFrame(f: FramePlan) {
    if (this.dismissed.has(f.id)) return
    const props = { w: f.w, h: f.h, name: f.name, color: f.color }
    const meta = { or: true, target: f.target, refs: f.refs }
    const at = `${f.x},${f.y}`
    let s = this.shape(f.id)
    if (!s) {
      this.put([
        schema.types.shape.create({
          id: f.id,
          type: 'frame',
          parentId: PAGE,
          index: this.nextIndex(PAGE),
          x: f.x,
          y: f.y,
          opacity: 0,
          meta,
          props,
        } as any),
      ])
      this.animate(f.id, { opacity: 1 }, FADE)
    } else {
      // tldraw drops a frame into whatever frame is under it when someone drags it: Claude's frames sit on the page
      if (s.parentId !== PAGE && this.shape(s.parentId as TLShapeId)?.meta.or) {
        s = this.reparent(s, PAGE)
        this.put([s])
      }
      const moved = at !== this.placed.get(f.id) && !this.pinned.has(f.id)
      if (JSON.stringify(props) !== this.written.get(f.id) || moved) {
        this.put([{ ...s, meta, props: { ...s.props, name: f.name, color: f.color } } as TLShape])
        this.animate(f.id, { opacity: 1, w: f.w, h: f.h, ...(moved ? { x: f.x, y: f.y } : {}) }, GLIDE)
      }
    }
    this.written.set(f.id, JSON.stringify(props))
    this.placed.set(f.id, at)
  }

  /** Returns true when Claude changed this item (new, edited, or moved to another frame). */
  private syncItem(it: ItemPlan): boolean {
    if (this.dismissed.has(it.id) || !this.shape(it.parent)) return false
    if (it.kind === 'arrow') return this.syncArrow(it)

    const spec = describe(it)
    const key = JSON.stringify(spec.props)
    const at = `${it.parent}|${it.x},${it.y}`
    let s = this.shape(it.id)

    if (!s) {
      this.put([
        schema.types.shape.create({
          id: it.id,
          type: spec.type,
          parentId: it.parent,
          index: this.nextIndex(it.parent),
          x: it.x,
          y: it.y - 14,
          opacity: 0,
          meta: spec.meta,
          props: { ...spec.initial, ...spec.props },
        } as any),
      ])
      this.animate(it.id, { y: it.y, opacity: 1 }, FADE)
      this.written.set(it.id, key)
      this.placed.set(it.id, at)
      return it.kind !== 'label'
    }

    let changed = false
    if (key !== this.written.get(it.id)) {
      s = { ...s, meta: spec.meta, props: { ...s.props, ...spec.props } } as TLShape
      this.put([s])
      this.written.set(it.id, key)
      changed = it.kind !== 'label'
    }

    if (at !== this.placed.get(it.id)) {
      if (s.parentId !== it.parent) {
        // Claude moved it to another frame (sorted into a cluster): it flies there, even if someone had moved it
        this.put([this.reparent(s, it.parent)])
        this.animate(it.id, { x: it.x, y: it.y, opacity: 1 }, FLY)
        this.pinned.delete(it.id)
        changed = true
      } else if (!this.pinned.has(it.id)) {
        // making room for something else
        this.animate(it.id, { x: it.x, y: it.y, opacity: 1 }, GLIDE)
      }
      this.placed.set(it.id, at)
    }
    return changed
  }

  private syncArrow(it: Extract<ItemPlan, { kind: 'arrow' }>) {
    if (!this.shape(it.from) || !this.shape(it.to)) return false
    const { props, initial } = arrowProps(it.label)
    const key = JSON.stringify(props)
    const s = this.shape(it.id)
    if (!s) {
      this.put([
        schema.types.shape.create({
          id: it.id,
          type: 'arrow',
          parentId: it.parent,
          index: this.nextIndex(it.parent),
          opacity: 0,
          meta: { or: true, ref: it.ref },
          props: { ...initial, ...props },
        } as any),
        ...(['start', 'end'] as const).map(terminal =>
          schema.types.binding.create({
            id: createBindingId(`${it.id.slice('shape:'.length)}:${terminal}`),
            type: 'arrow',
            fromId: it.id,
            toId: terminal === 'start' ? it.from : it.to,
            props: { terminal, normalizedAnchor: { x: 0.5, y: 0.5 }, isPrecise: false, isExact: false, snap: 'none' },
          } as any),
        ),
      ])
      this.animate(it.id, { opacity: 1 }, FADE)
      this.written.set(it.id, key)
      return true
    }
    if (key === this.written.get(it.id)) return false
    this.put([{ ...s, props: { ...s.props, ...props } } as TLShape])
    this.written.set(it.id, key)
    return true
  }

  // ── animation (Claude moves shapes the way a person would: you see them travel) ──

  private animate(id: TLShapeId, to: Record<string, number>, how: { ms: number; ease: (t: number) => number }) {
    const s = this.shape(id)
    if (!s) return
    const props = s.props as Record<string, unknown>
    const from: Record<string, number> = {}
    for (const k of Object.keys(to)) {
      from[k] = k === 'x' || k === 'y' || k === 'opacity' ? (s as any)[k] : (props[k] as number)
    }
    this.anims.set(id, { start: Date.now(), ms: how.ms, ease: how.ease, from, to })
    this.animTimer ??= setInterval(() => this.tickAnims(), 16)
  }

  private tickAnims() {
    const now = Date.now()
    const out: TLShape[] = []
    for (const [id, a] of this.anims) {
      const s = this.shape(id)
      if (!s) {
        this.anims.delete(id)
        continue
      }
      const t = Math.min(1, (now - a.start) / a.ms)
      const e = a.ease(t)
      const v = (k: string) => a.from[k] + (a.to[k] - a.from[k]) * e
      const next: any = { ...s, props: { ...s.props } }
      for (const k of Object.keys(a.to)) {
        if (k === 'x' || k === 'y' || k === 'opacity') next[k] = v(k)
        else next.props[k] = v(k)
      }
      out.push(next)
      if (t >= 1) this.anims.delete(id)
    }
    try {
      if (out.length) transact(() => this.put(out))
    } catch (err) {
      console.error('[canvas] animation step failed:', err)
      this.anims.clear()
    }
    if (!this.anims.size && this.animTimer) {
      clearInterval(this.animTimer)
      this.animTimer = null
    }
  }

  // ── presence ──────────────────────────────────────────────────────────────

  /** Point at what just changed: cursor, selection, and (for followers) the camera. */
  private lookAt(p: Plan, ids: TLShapeId[]) {
    const boxes = ids.map(id => this.plannedBox(p, id)).filter((b): b is Box => !!b)
    if (!boxes.length) return
    const last = boxes[boxes.length - 1]
    this.cursorGoal = { x: last.x + last.w - 8, y: last.y + last.h - 6 }

    // followers see the whole frame if it's readable, otherwise just the change
    const frames = [...new Set(ids.map(id => p.items.find(i => i.id === id)?.parent ?? id))]
      .map(id => p.frames.find(f => f.id === id))
      .filter((f): f is FramePlan => !!f)
      .map(f => this.frameBox(f))
    const area = union(frames.length ? frames : boxes)
    this.camera = cameraFor(zoomFor(area) >= 0.55 ? area : union(boxes))

    this.selected = ids.filter(id => !id.includes('label'))
    if (this.clearSelection) clearTimeout(this.clearSelection)
    this.clearSelection = setTimeout(() => {
      this.selected = []
    }, 2200)
  }

  /** Where a frame is now (it may have been dragged), at its planned size. */
  private frameBox(f: FramePlan): Box {
    const s = this.shape(f.id)
    return { x: s?.x ?? f.x, y: s?.y ?? f.y, w: f.w, h: f.h }
  }

  /** Where an item ends up (a sorted sticky is still mid-flight). */
  private plannedBox(p: Plan, id: TLShapeId): Box | null {
    const it = p.items.find(i => i.id === id)
    if (!it || it.kind === 'arrow') {
      const f = p.frames.find(fr => fr.id === id)
      return f ? this.frameBox(f) : null
    }
    const f = p.frames.find(fr => fr.id === it.parent)
    const s = this.shape(it.id)
    if (!f) return null
    const fb = this.frameBox(f)
    const pinned = s && this.pinned.has(it.id) && s.parentId === it.parent
    const x = fb.x + (pinned ? s!.x : it.x)
    const y = fb.y + (pinned ? s!.y : it.y)
    const size = it.kind === 'sticky' ? { w: STICKY, h: STICKY } : it.kind === 'label' ? { w: it.w, h: 24 } : { w: it.w, h: it.h }
    return { x, y, ...size }
  }

  private tickPresence() {
    const c = this.cursor
    const goal = this.cursorGoal
    const dx = goal.x - c.x
    const dy = goal.y - c.y
    const moving = Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5
    if (moving) {
      c.x += dx * 0.14
      c.y += dy * 0.14
    }
    const now = Date.now()
    // stay "active" so the cursor never fades out: Claude is always in the room
    if (!moving && now - this.lastPresence < 1000 && this.presence.get()?.chatMessage === this.chat) return
    this.lastPresence = now
    this.presence.set(
      InstancePresenceRecordType.create({
        id: InstancePresenceRecordType.createId('claude'),
        userId: createUserId('claude'),
        userName: 'Claude',
        color: COLOR,
        currentPageId: PAGE,
        lastActivityTimestamp: now,
        cursor: { x: c.x, y: c.y, type: 'default', rotation: 0 },
        camera: this.camera,
        screenBounds: { x: 0, y: 0, w: SCREEN.w, h: SCREEN.h },
        selectedShapeIds: this.selected,
        chatMessage: this.chat,
      }),
    )
  }
}

// ── helpers ─────────────────────────────────────────────────────────────────

function union(boxes: Box[]): Box {
  const x = Math.min(...boxes.map(b => b.x))
  const y = Math.min(...boxes.map(b => b.y))
  const r = Math.max(...boxes.map(b => b.x + b.w))
  const btm = Math.max(...boxes.map(b => b.y + b.h))
  return { x, y, w: r - x, h: btm - y }
}

const MARGIN = 96
const zoomFor = (b: Box) => Math.min(1, (SCREEN.w - MARGIN * 2) / b.w, (SCREEN.h - MARGIN * 2) / b.h)

/** A camera that centres `b` on Claude's screen. tldraw: screen = (page + camera) * z */
function cameraFor(b: Box) {
  const z = Math.max(0.1, zoomFor(b))
  return { x: SCREEN.w / z / 2 - (b.x + b.w / 2), y: SCREEN.h / z / 2 - (b.y + b.h / 2), z }
}

/**
 * An in-process socket pair: the room sees an ordinary WebSocket, Claude's
 * sync client sees an ordinary client socket.
 */
function loopback(room: TLSocketRoom<TLRecord>, sessionId: string): TLPersistentClientSocket<any, any> {
  const toClient = new Set<(msg: any) => void>()
  const toServer = { message: new Set<(e: { data: string }) => void>(), close: new Set<() => void>(), error: new Set<() => void>() }
  type Ev = keyof typeof toServer

  const server = {
    readyState: 1,
    send(data: string) {
      const msg = JSON.parse(data)
      queueMicrotask(() => toClient.forEach(cb => cb(msg)))
    },
    close() {
      server.readyState = 3
      toServer.close.forEach(cb => cb())
    },
    addEventListener(type: Ev, cb: any) {
      toServer[type]?.add(cb)
    },
    removeEventListener(type: Ev, cb: any) {
      toServer[type]?.delete(cb)
    },
  }
  room.handleSocketConnect({ sessionId, socket: server as any })

  return {
    connectionStatus: 'online',
    sendMessage(msg: unknown) {
      const data = JSON.stringify(msg)
      queueMicrotask(() => toServer.message.forEach(cb => cb({ data })))
    },
    onReceiveMessage(cb: (msg: any) => void) {
      toClient.add(cb)
      return () => toClient.delete(cb)
    },
    onStatusChange() {
      return () => {}
    },
    restart() {},
    close() {
      server.close()
    },
  } as TLPersistentClientSocket<any, any>
}
