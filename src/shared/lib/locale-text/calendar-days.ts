const DAY_MS = 24 * 60 * 60_000;

/**
 * Local calendar days from `atMs` to `nowMs`: 23:00 yesterday seen at 08:00 is 1, not 0. Rounded
 * over the two midnights so a daylight-saving day of 23 or 25 hours still counts as one. Negative
 * for a time in the future; NaN for an invalid time.
 */
export function calendarDaysBetween(atMs: number, nowMs: number): number {
  const at = new Date(atMs);
  at.setHours(0, 0, 0, 0);
  const now = new Date(nowMs);
  now.setHours(0, 0, 0, 0);
  return Math.round((now.getTime() - at.getTime()) / DAY_MS);
}
