import { useFormatter } from 'use-intl';

const MS_PER_DAY = 86_400_000;

const CLOCK = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;

/** A clock time today, a weekday and time within the week, a date beyond it, all in the formatter's zone. */
export function useClockTime(nowMs: number): (atMs: number) => string {
  const format = useFormatter();
  const dayOf = (ms: number) => format.dateTime(ms, { year: 'numeric', month: 'numeric', day: 'numeric' });
  return (atMs) => {
    const time = format.dateTime(atMs, CLOCK);
    if (dayOf(atMs) === dayOf(nowMs)) return time;
    const withinWeek = Math.abs(atMs - nowMs) < 6 * MS_PER_DAY;
    // Written side by side: Korean and Japanese would put the weekday beside a time in brackets.
    return `${format.dateTime(atMs, withinWeek ? { weekday: 'short' } : { month: 'short', day: 'numeric' })} ${time}`;
  };
}
