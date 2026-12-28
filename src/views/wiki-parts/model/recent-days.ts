import type { RecentChange } from '@/shared/contract/wiki';
import { calendarDaysBetween } from '@/shared/lib/locale-text/calendar-days';

export interface RecentDay {
  /** A moment of it. */
  at: Date;
  /** How many days before today it is. */
  ago: number;
  changes: RecentChange[];
}

/** The changes under the days of the person's calendar, in the order they come. */
export function recentDays(recent: readonly RecentChange[], nowMs: number): RecentDay[] {
  const days: RecentDay[] = [];
  for (const one of recent) {
    if (one.change.committedAt === null) continue;
    const atMs = Date.parse(one.change.committedAt);
    const ago = calendarDaysBetween(atMs, nowMs);
    const last = days.at(-1);
    if (last?.ago === ago) last.changes.push(one);
    else days.push({ at: new Date(atMs), ago, changes: [one] });
  }
  return days;
}
