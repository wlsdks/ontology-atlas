/** The session-start meters' scale: every tool's read against the Codex cap. */

/** A session-start read never draws narrower than a visible sliver. */
export const LOAD_MIN_FILL_PX = 3;

/**
 * Where a tool's session-start read sits on one scale, the Codex cap, so the two meters compare
 * and the cap tick is the track's end. O(1).
 */
export function loadFraction(bytes: number, capBytes: number): number {
  if (capBytes <= 0) return 1;
  return Math.min(1, Math.max(0, bytes / capBytes));
}
