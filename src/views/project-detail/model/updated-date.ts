import { calendarDaysBetween } from "@/shared/lib/locale-text/calendar-days";

/** Days a change is told by how long ago it was; past them its date says more. */
const AGO_DAYS = 7;

/** The newest of the times given, `null` when none is readable. O(n). */
export function latestChangeMs(times: Iterable<string | Date | null | undefined>): number | null {
  let latest: number | null = null;
  for (const time of times) {
    const at = time ? new Date(time).getTime() : Number.NaN;
    if (!Number.isNaN(at) && (latest === null || at > latest)) latest = at;
  }
  return latest;
}

/**
 * When something last changed, in words: `ageOf` for the last week, then the day ("11월 13일",
 * "Dec 9"), with the year only when it is not this year's.
 */
export function changedWords(atMs: number, locale: string, nowMs: number, ageOf: (days: number) => string): string {
  const days = Math.max(0, calendarDaysBetween(atMs, nowMs));
  if (days < AGO_DAYS) return ageOf(days);
  const thisYear = new Date(atMs).getFullYear() === new Date(nowMs).getFullYear();
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", ...(thisYear ? {} : { year: "numeric" }) }).format(atMs);
}
