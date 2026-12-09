/**
 * The calendar day a commit falls on, seen from one reference instant, so the timeline can group
 * shared commits under one day label each. Days are the reader's local calendar days (or
 * `timeZone` when given), never 24-hour windows from now.
 */
export interface DayBucket {
  /** `YYYY-MM-DD` in the zone; equal keys share a label. */
  key: string;
  relation: "today" | "yesterday" | "earlier";
  /** The date in the locale's short month-and-day words (`Dec 8` in English), with the year only when it differs. */
  date: string;
}

export function dayBucket(
  isoTime: string,
  referenceMs: number,
  locale: string,
  timeZone?: string,
): DayBucket | null {
  const at = new Date(isoTime);
  if (Number.isNaN(at.getTime())) return null;
  const day = calendarDay(at, timeZone);
  const today = calendarDay(new Date(referenceMs), timeZone);
  const yesterdayKey = previousDayKey(today.key);
  const relation = day.key === today.key ? "today" : day.key === yesterdayKey ? "yesterday" : "earlier";
  const date = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    ...(day.year !== today.year ? { year: "numeric" as const } : {}),
    ...(timeZone ? { timeZone } : {}),
  }).format(at);
  return { key: day.key, relation, date };
}

const DAY_MS = 86_400_000;

/** The calendar day before `key`, by date arithmetic, so a 23- or 25-hour day cannot skew it. */
function previousDayKey(key: string): string {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day) - DAY_MS).toISOString().slice(0, 10);
}

function calendarDay(at: Date, timeZone: string | undefined): { key: string; year: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    ...(timeZone ? { timeZone } : {}),
  }).formatToParts(at);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? "";
  return { key: `${part("year")}-${part("month")}-${part("day")}`, year: part("year") };
}
