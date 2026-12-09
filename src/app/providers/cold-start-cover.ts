/**
 * When the launch cover names a folder's opening, and when it may lift. Times are milliseconds on
 * the document's clock (`performance.now()`), which starts with the launch the person waits on.
 */

/**
 * A wait shorter than this reads as the launch itself, so the cover stays bare canvas. The window
 * has already stood empty through the WebView's start, so a longer delay only adds a blank pause.
 */
export const COLD_START_WAIT_DELAY_MS = 150;

/** Once named, the wait stays this long after its entry has finished: time to read its one line. */
export const COLD_START_WAIT_HOLD_MS = 300;

export function msUntilWaitShows(nowMs: number): number {
  return Math.max(0, COLD_START_WAIT_DELAY_MS - nowMs);
}

/** At once when the wait was never named; otherwise not before its entry and hold are over. */
export function msUntilCoverLifts(nowMs: number, waitShownAtMs: number | null, waitEntryMs: number): number {
  if (waitShownAtMs === null) return 0;
  return Math.max(0, waitShownAtMs + waitEntryMs + COLD_START_WAIT_HOLD_MS - nowMs);
}
