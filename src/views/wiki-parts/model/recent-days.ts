import type { RecentChange } from '@/shared/contract/wiki';

export interface RecentDay {
  /** Its first moment, by the person's clock. */
  start: Date;
  /** How many days before today it is. */
  ago: number;
  changes: RecentChange[];
}

const dayStart = (moment: number) => {
  const day = new Date(moment);
  day.setHours(0, 0, 0, 0);
  return day;
};

/** Days between two midnights, one of which may be an hour off by summer time. */
const daysBetween = (one: Date, other: Date) => Math.round((other.getTime() - one.getTime()) / 86_400_000);

/** The changes under the days of the person's calendar, in the order they come. */
export function recentDays(recent: readonly RecentChange[], nowMs: number): RecentDay[] {
  const today = dayStart(nowMs);
  const days: RecentDay[] = [];
  for (const one of recent) {
    if (one.change.committedAt === null) continue;
    const start = dayStart(Date.parse(one.change.committedAt));
    const last = days.at(-1);
    if (last && last.start.getTime() === start.getTime()) last.changes.push(one);
    else days.push({ start, ago: daysBetween(start, today), changes: [one] });
  }
  return days;
}
