import { useCallback } from 'react';
import { useFormatter } from 'use-intl';

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
const MONTH_MS = (365 / 12) * DAY_MS;
const YEAR_MS = 365 * DAY_MS;

/** How long ago a claim's day was, in whole days, weeks and months that have passed: 47 days are six weeks, not two months. */
export function useClaimAge(): (day: string) => string | null {
  const format = useFormatter();
  return useCallback((day) => {
    const when = new Date(`${day}T00:00:00`);
    if (Number.isNaN(when.getTime())) return null;
    const now = new Date();
    const ageMs = now.getTime() - when.getTime();
    if (ageMs < DAY_MS || ageMs >= 2 * YEAR_MS) return format.relativeTime(when, { now });
    const [unit, unitMs] = ageMs < WEEK_MS ? (['day', DAY_MS] as const) : ageMs < 2 * MONTH_MS ? (['week', WEEK_MS] as const) : (['month', MONTH_MS] as const);
    return format.relativeTime(new Date(now.getTime() - Math.floor(ageMs / unitMs) * unitMs), { now, unit });
  }, [format]);
}
