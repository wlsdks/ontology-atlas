import { useFormatter } from 'use-intl';

const MS_PER_DAY = 86_400_000;

/** A clock time today, a weekday and time within the week, a date beyond it, all in the formatter's zone. */
export function useClockTime(nowMs: number): (atMs: number) => string {
  const format = useFormatter();
  const dayOf = (ms: number) => format.dateTime(ms, { year: 'numeric', month: 'numeric', day: 'numeric' });
  return (atMs) => {
    const sameDay = dayOf(atMs) === dayOf(nowMs);
    if (sameDay) return format.dateTime(atMs, { hour: 'numeric', minute: '2-digit' });
    const withinWeek = Math.abs(atMs - nowMs) < 6 * MS_PER_DAY;
    return format.dateTime(atMs, withinWeek
      ? { weekday: 'short', hour: 'numeric', minute: '2-digit' }
      : { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  };
}
