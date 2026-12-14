/** One wire between two stages on the path: lit when the selected stage lies past it. */
export interface TrailSegment {
  lit: boolean;
  /** When its scaleX starts, so the lit front travels as one line from the old stage to the new. */
  delayMs: number;
}

/**
 * The trail from the first stage to the selected one, as `segmentCount` wires. A move lights the
 * wires it passes nearest first, or darkens them farthest first, spread over `travelMs`; the first
 * selection (`from` null) is drawn at once. O(segmentCount).
 */
export function litTrail(segmentCount: number, from: number | null, to: number, travelMs: number): TrailSegment[] {
  const low = from === null ? to : Math.min(from, to);
  const high = from === null ? to : Math.max(from, to);
  const step = high > low ? travelMs / (high - low) : 0;
  return Array.from({ length: segmentCount }, (_, index) => {
    const moves = index >= low && index < high;
    const order = from !== null && from < to ? index - low : high - 1 - index;
    return { lit: index < to, delayMs: moves ? Math.round(order * step) : 0 };
  });
}
