import { useCallback } from 'react';
import { useFormatter } from 'use-intl';

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/** How long ago a claim's day was; an age between one and two years is told in months, since rounded to years a year and a half reads as two. */
export function useClaimAge(): (day: string) => string | null {
  const format = useFormatter();
  return useCallback((day) => {
    const when = new Date(`${day}T00:00:00`);
    if (Number.isNaN(when.getTime())) return null;
    const now = new Date();
    const ageMs = now.getTime() - when.getTime();
    return format.relativeTime(when, ageMs >= YEAR_MS && ageMs < 2 * YEAR_MS ? { now, unit: 'month' } : { now });
  }, [format]);
}
