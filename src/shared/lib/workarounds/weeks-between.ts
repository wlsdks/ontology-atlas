const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Whole weeks from one `YYYY-MM-DD` day to a later one. */
export function weeksBetween(earlierDay: string, laterDay: string): number {
  return Math.round((Date.parse(`${laterDay}T00:00:00Z`) - Date.parse(`${earlierDay}T00:00:00Z`)) / WEEK_MS);
}
