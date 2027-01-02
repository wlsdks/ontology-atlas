const pad = (value: number) => String(value).padStart(2, '0');

const stampOf = (day: Date) => `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;

/** Today in the person's own calendar, `YYYY-MM-DD`, as the organization commands take it. */
export function todayStamp(now = new Date()): string {
  return stampOf(now);
}

/** The calendar day `days` before `stamp` (`YYYY-MM-DD`), counted in the person's own calendar. */
export function daysBefore(stamp: string, days: number): string {
  const [year, month, day] = stamp.split('-').map(Number);
  return stampOf(new Date(year!, month! - 1, day! - days));
}

const DAY_MS = 86_400_000;

/** Whole days from `due` to today, both `YYYY-MM-DD` in the person's calendar; 0 for a day to come or no day. */
export function daysSince(due: string, today = todayStamp()): number {
  const from = Date.parse(`${due}T00:00:00Z`);
  const to = Date.parse(`${today}T00:00:00Z`);
  return Number.isNaN(from) || Number.isNaN(to) ? 0 : Math.max(0, Math.round((to - from) / DAY_MS));
}
