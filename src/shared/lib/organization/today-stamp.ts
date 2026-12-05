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
