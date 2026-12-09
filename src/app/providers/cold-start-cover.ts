/**
 * When the launch cover names a folder's opening, and when it may lift. Times are milliseconds on
 * the document's clock (`performance.now()`), which starts with the launch the person waits on.
 */

/**
 * The anti-flash delay a route's loading stand-in keeps (`route-loading-in`): most opens finish inside
 * it, so they name nothing and pay no hold. Counted from when the folder starts opening.
 */
export const COLD_START_WAIT_DELAY_MS = 400;

/** Once named, the wait stays this long after its entry has finished: time to read its one line. */
export const COLD_START_WAIT_HOLD_MS = 300;

/**
 * The cover's way out, counted from when it took over: the span a person keeps attention on one wait.
 * A remembered folder of 2,000 documents draws its first part about 1 s into the launch, so only a
 * stalled restore reaches it; then the shell's own opening pane, with its folder chip, stands instead.
 */
export const COLD_START_COVER_LIMIT_MS = 10_000;

export function msUntilWaitShows(nowMs: number, openingSinceMs: number): number {
  return Math.max(0, openingSinceMs + COLD_START_WAIT_DELAY_MS - nowMs);
}

/** At once when the wait was never named; otherwise not before its entry and hold are over. */
export function msUntilCoverLifts(nowMs: number, waitShownAtMs: number | null, waitEntryMs: number): number {
  if (waitShownAtMs === null) return 0;
  return Math.max(0, waitShownAtMs + waitEntryMs + COLD_START_WAIT_HOLD_MS - nowMs);
}

/** The latest the cover lifts whatever stands under it; a named wait still keeps its hold. */
export function msUntilCoverGivesWay(
  nowMs: number,
  coverSinceMs: number,
  waitShownAtMs: number | null,
  waitEntryMs: number,
): number {
  return Math.max(coverSinceMs + COLD_START_COVER_LIMIT_MS - nowMs, msUntilCoverLifts(nowMs, waitShownAtMs, waitEntryMs), 0);
}
