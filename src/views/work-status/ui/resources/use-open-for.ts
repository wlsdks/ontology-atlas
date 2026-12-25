import { useTranslations } from 'use-intl';

import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';

import { useAgeWords } from '../sessions/use-age';

const DAY_MS = 24 * 3_600_000;

/** How long the program has run; from a day on in whole days, since "day 2" would also mean the second one. */
export function useOpenFor({ short = false } = {}) {
  const t = useTranslations('workStatus.resources');
  const ageWords = useAgeWords();
  return (sinceMs: number, nowMs: number) => {
    const days = Math.floor((nowMs - sinceMs) / DAY_MS);
    return days >= 1 ? t('openDays', { days }) : t(short ? 'openForShort' : 'openFor', { age: ageWords(stepAgeOf(sinceMs, nowMs, 'active').text) });
  };
}
