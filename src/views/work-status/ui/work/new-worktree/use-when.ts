import { useFormatter, useTranslations } from 'use-intl';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Whole units alone, as every other age on the screen: 1 hour 40 minutes ago is 1 hour, not 2. */
const wholeAge = (ageMs: number): number => {
  const unit = ageMs < HOUR_MS ? MINUTE_MS : ageMs < DAY_MS ? HOUR_MS : DAY_MS;
  return Math.floor(ageMs / unit) * unit;
};

/** How long ago something was, such as "2 days ago"; within the last minute it was just now. */
export function useWhen(nowMs: number): (atMs: number) => string {
  const t = useTranslations('workStatus.startWork.pane');
  const format = useFormatter();
  return (atMs) => (nowMs - atMs < MINUTE_MS ? t('now') : format.relativeTime(new Date(nowMs - wholeAge(nowMs - atMs)), { now: nowMs, style: 'narrow' }));
}
