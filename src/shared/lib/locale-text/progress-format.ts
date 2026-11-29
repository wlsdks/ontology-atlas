/**
 * Progress copy that does not pretend to know what it does not. It lives in `shared` because
 * app-update downloads and agent-tool installation both need the judgement
 * (`.claude/rules/architecture.md`); a copy each would eventually draw 0% for an unknown total.
 */

/**
 * Done out of total in whole percent, floored in integers and 100 only once all arrived, so a
 * transfer still running never reads as finished. 0 without a positive total.
 */
export function progressPercent(done: number, total: number): number {
  if (!(total > 0)) return 0;
  if (done >= total) return 100;
  return Math.min(99, Math.max(0, Math.floor((done * 100) / total)));
}

/**
 * `null` when the total is unknown — no invented percentage. A non-positive
 * denominator counts as unknown for the same reason: putting a division by zero
 * on screen draws the arithmetic accident, not the progress.
 */
export function formatDownloadProgress(received: number, total: number | null): string | null {
  if (total === null || total <= 0) return null;
  return `${progressPercent(received, total)}%`;
}
