import type { Box } from 'tldraw'

/**
 * What someone asked to see on the board (from the transcript or the
 * outcomes): it gets a short outline. Kept outside React state: the overlay
 * reads it every animation frame while the outline shows, then clears it.
 * (Claude's own pointing is its real cursor.)
 */
export class ClaudeMarker {
  /** page-space bounds of what to outline, until the outline fades */
  target: Box | null = null
  pointedAt = 0
  /** the overlay starts its animation here */
  onPoint: (() => void) | null = null

  point(bounds: Box) {
    this.target = bounds
    this.pointedAt = performance.now()
    this.onPoint?.()
  }
}
