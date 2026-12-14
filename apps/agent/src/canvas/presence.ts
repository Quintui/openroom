import { atom } from '@tldraw/state'
import { createUserId, InstancePresenceRecordType, type TLInstancePresence, type TLPageId, type TLShapeId } from '@tldraw/tlschema'
import type { AgentStatus } from '@openroom/shared'
import type { Box } from './plan.ts'

/**
 * Claude's presence on the canvas, the same record a browser sends: a named
 * cursor, what it has selected, a "thinking…" bubble, and the camera a
 * follower sees ("Follow Claude").
 */

const PAGE = 'page:page' as TLPageId
const COLOR = '#d97757'
/** Claude's "screen": what a follower's camera frames */
const SCREEN = { w: 1440, h: 860 }
const MARGIN = 96
/** while the cursor glides: about 30 updates a second */
const MOVING_MS = 33
/** at rest: refresh now and then so the cursor never fades out (Claude is always in the room) */
const IDLE_MS = 1000

export class ClaudePresence {
  /** What the sync client sends to everyone. */
  readonly record = atom<TLInstancePresence | null>('claude presence', null)
  private cursor = { x: 0, y: 0 }
  private cursorGoal = { x: 0, y: 0 }
  private camera = { x: 0, y: 0, z: 1 }
  private chat = ''
  private selected: TLShapeId[] = []
  private clearSelection: ReturnType<typeof setTimeout> | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private closed = false

  constructor() {
    this.tick()
  }

  setStatus(status: AgentStatus) {
    this.chat = status === 'thinking' ? 'thinking…' : status === 'drawing' ? 'drawing…' : ''
    this.wake()
  }

  /**
   * Point at what just changed: the cursor goes to the last change, the
   * selection shows all of them, and followers see the whole frame when it's
   * readable on one screen, otherwise just the changes.
   */
  lookAt(changes: Box[], frames: Box[], selected: TLShapeId[]) {
    if (!changes.length) return
    const last = changes[changes.length - 1]
    this.cursorGoal = { x: last.x + last.w - 8, y: last.y + last.h - 6 }
    const area = union(frames.length ? frames : changes)
    this.camera = cameraFor(zoomFor(area) >= 0.55 ? area : union(changes))

    this.selected = selected
    if (this.clearSelection) clearTimeout(this.clearSelection)
    this.clearSelection = setTimeout(() => {
      this.selected = []
    }, 2200)
    this.wake()
  }

  close() {
    this.closed = true
    if (this.timer) clearTimeout(this.timer)
    if (this.clearSelection) clearTimeout(this.clearSelection)
    this.timer = this.clearSelection = null
  }

  /** Update now (something changed), then carry on with the usual rhythm. */
  private wake() {
    if (this.closed) return
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => this.tick(), 0)
  }

  private tick() {
    if (this.closed) return
    const dx = this.cursorGoal.x - this.cursor.x
    const dy = this.cursorGoal.y - this.cursor.y
    const moving = Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5
    if (moving) {
      this.cursor.x += dx * 0.14
      this.cursor.y += dy * 0.14
    }
    const now = Date.now()
    this.record.set(
      InstancePresenceRecordType.create({
        id: InstancePresenceRecordType.createId('claude'),
        userId: createUserId('claude'),
        userName: 'Claude',
        color: COLOR,
        currentPageId: PAGE,
        lastActivityTimestamp: now,
        cursor: { x: this.cursor.x, y: this.cursor.y, type: 'default', rotation: 0 },
        camera: this.camera,
        screenBounds: { x: 0, y: 0, w: SCREEN.w, h: SCREEN.h },
        selectedShapeIds: this.selected,
        chatMessage: this.chat,
      }),
    )
    this.timer = setTimeout(() => this.tick(), moving ? MOVING_MS : IDLE_MS)
  }
}

function union(boxes: Box[]): Box {
  const x = Math.min(...boxes.map(b => b.x))
  const y = Math.min(...boxes.map(b => b.y))
  const right = Math.max(...boxes.map(b => b.x + b.w))
  const bottom = Math.max(...boxes.map(b => b.y + b.h))
  return { x, y, w: right - x, h: bottom - y }
}

const zoomFor = (box: Box) => Math.min(1, (SCREEN.w - MARGIN * 2) / box.w, (SCREEN.h - MARGIN * 2) / box.h)

/** A camera that centres `box` on Claude's screen. tldraw: screen = (page + camera) * z */
function cameraFor(box: Box) {
  const z = Math.max(0.1, zoomFor(box))
  return { x: SCREEN.w / z / 2 - (box.x + box.w / 2), y: SCREEN.h / z / 2 - (box.y + box.h / 2), z }
}
