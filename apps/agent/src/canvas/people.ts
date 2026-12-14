import type { RecordsDiff } from '@tldraw/store'
import type { TLRecord, TLShape, TLShapeId } from '@tldraw/tlschema'
import type { Room } from '@openroom/shared'
import type { Animator } from './animate.ts'
import { textOf, type EchoFilter } from './echo.ts'
import { isClaudes, isMarkedByClaude, isPlannedId, unmarked, type PeoplesChoices } from './ownership.ts'
import { editedNoteText } from './shapes.ts'

/**
 * What people do to Claude's shapes, and how Claude takes it:
 *
 *   drag one         it stays where they put it (pinned), fully visible
 *   rewrite a sticky the room's note takes their text (Notes tab, export, prompts)
 *   delete one       it stays deleted; a sticky takes its note off the board
 *   undo a delete    it's welcome back
 *   copy one         the copy is theirs, not Claude's
 *
 * Only changes from the sync server arrive here. They include late echoes of
 * Claude's own writes, which the echo filter tells apart.
 */

/** wait this long after someone's last keystroke before telling the room the sticky's new text */
const EDIT_SETTLE_MS = 800

/** What Claude tells the room when people change its stickies: the room store, or a stub in tests. */
export type NoteFeedback = {
  dismissNote(roomId: string, noteId: string): void
  editNote(roomId: string, noteId: string, text: string): void
  /** a deleted sticky came back (undo); without it the sticky stays on the board as the person's */
  restoreNote?(roomId: string, noteId: string): void
}

/** The parts of Claude's canvas client this needs. */
export type Canvas = {
  room(): Room | null
  shape(id: TLShapeId): TLShape | undefined
  has(id: TLShapeId): boolean
  put(shapes: TLShape[]): void
}

export class PeopleEdits {
  private pendingEdits = new Map<TLShapeId, ReturnType<typeof setTimeout>>()

  constructor(
    private canvas: Canvas,
    private echoes: EchoFilter,
    private choices: PeoplesChoices,
    private animator: Animator,
    private feedback: NoteFeedback,
  ) {}

  changed(changes: RecordsDiff<TLRecord>) {
    const unmark: TLShapeId[] = []
    const opaque: TLShapeId[] = []

    for (const record of Object.values(changes.added)) {
      if (record.typeName !== 'shape' || !isMarkedByClaude(record)) continue
      // tldraw copies meta: a duplicate or paste of Claude's shape is the person's own shape
      if (!isPlannedId(record.id) || !this.broughtBack(record)) unmark.push(record.id)
    }

    for (const [before, after] of Object.values(changes.updated)) {
      if (after.typeName !== 'shape' || before.typeName !== 'shape' || !isClaudes(after) || after.type === 'arrow') continue
      if (this.echoes.movedByPerson(after)) {
        // someone dragged it: it stays where they put it (even if they grabbed it mid fade-in)
        this.animator.stop(after.id)
        this.choices.pin(after.id)
        this.echoes.remember(after)
        if (after.opacity < 1) opaque.push(after.id)
      }
      if (after.type === 'note' && textOf(before) !== textOf(after) && this.echoes.textByPerson(after)) this.editSoon(after.id)
    }

    for (const record of Object.values(changes.removed)) {
      if (record.typeName !== 'shape' || !isClaudes(record) || this.canvas.has(record.id)) continue
      this.deleted(record)
    }

    // write back once this change has settled, never from inside it
    if (unmark.length || opaque.length) queueMicrotask(() => this.fix(unmark, opaque))
  }

  /** Report sticky edits that are still settling (Claude is leaving). */
  flush() {
    for (const [id, timer] of this.pendingEdits) {
      clearTimeout(timer)
      this.reportEdit(id)
    }
    this.pendingEdits.clear()
  }

  /** Someone deleted one of Claude's shapes: it stays deleted, and a sticky takes its note off the board. */
  private deleted(shape: TLShape) {
    this.animator.stop(shape.id)
    this.choices.dismiss(shape.id)
    this.cancelEdit(shape.id)
    const room = this.canvas.room()
    const noteId = shape.meta.noteId
    if (room && typeof noteId === 'string') this.feedback.dismissNote(room.id, noteId)
  }

  /**
   * One of Claude's shapes came back: someone pressed undo. Returns false when
   * Claude can't take it back (the room can't restore its note): then it stays
   * on the board as the person's sticky.
   */
  private broughtBack(shape: TLShape): boolean {
    this.choices.undismiss(shape.id)
    const room = this.canvas.room()
    const noteId = shape.meta.noteId
    const note = typeof noteId === 'string' ? room?.notes.find(n => n.id === noteId) : undefined
    if (!room || !note?.dismissed) return true
    if (!this.feedback.restoreNote) return false
    this.feedback.restoreNote(room.id, note.id)
    return true
  }

  /** Someone is rewriting one of Claude's stickies: once they pause, the room's note takes the new text. */
  private editSoon(id: TLShapeId) {
    this.cancelEdit(id)
    this.pendingEdits.set(
      id,
      setTimeout(() => {
        this.pendingEdits.delete(id)
        this.reportEdit(id)
      }, EDIT_SETTLE_MS),
    )
  }

  private cancelEdit(id: TLShapeId) {
    const timer = this.pendingEdits.get(id)
    if (timer) clearTimeout(timer)
    this.pendingEdits.delete(id)
  }

  private reportEdit(id: TLShapeId) {
    const shape = this.canvas.shape(id)
    const room = this.canvas.room()
    const noteId = shape?.meta.noteId
    if (shape?.type !== 'note' || typeof noteId !== 'string' || !room) return
    const note = room.notes.find(n => n.id === noteId)
    if (!note) return
    const speaker = room.segments.find(s => s.id === note.segmentId)?.speaker
    this.feedback.editNote(room.id, noteId, editedNoteText(shape.props.richText, note, speaker))
  }

  /** Copies lose Claude's mark; a shape grabbed mid fade-in becomes fully visible. */
  private fix(unmark: TLShapeId[], opaque: TLShapeId[]) {
    const fixes: TLShape[] = []
    for (const id of unmark) {
      const shape = this.canvas.shape(id)
      if (shape) fixes.push({ ...shape, meta: unmarked(shape.meta) })
    }
    for (const id of opaque) {
      const shape = this.canvas.shape(id)
      if (shape && shape.opacity < 1) fixes.push({ ...shape, opacity: 1 })
    }
    if (fixes.length) this.canvas.put(fixes)
  }
}
