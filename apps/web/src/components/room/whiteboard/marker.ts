import type { Box } from 'tldraw'

/**
 * What someone asked to see on the board (from the transcript or the
 * outcomes): it gets a short outline. Kept outside React state: the overlay
 * reads it every animation frame. (Claude's own pointing is its real cursor.)
 */
export class ClaudeMarker {
  /** page-space bounds of what to outline */
  target: Box | null = null
  /** bumped on every new change; the outline flashes when it moves */
  pulse = 0
  pulseAt = 0

  point(bounds: Box) {
    this.target = bounds
    this.pulse++
    this.pulseAt = performance.now()
  }
}
