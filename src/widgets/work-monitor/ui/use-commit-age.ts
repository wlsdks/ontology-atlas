import { useTranslations } from 'use-intl';

const HOUR_MS = 3_600_000;

/** Minutes, then whole hours for two days, then days. */
export function useCommitAge() {
  const t = useTranslations('workStatus');
  return (elapsedMs: number) => {
    const hours = Math.floor(elapsedMs / HOUR_MS);
    if (hours >= 48) return t('idle.days', { days: Math.floor(hours / 24) });
    if (hours >= 1) return t('age.hours', { hours, minutes: 0 });
    return t('age.minutes', { minutes: Math.max(1, Math.floor(elapsedMs / 60_000)) });
  };
}
