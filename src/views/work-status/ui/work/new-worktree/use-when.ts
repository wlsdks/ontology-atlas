import { useFormatter, useTranslations } from 'use-intl';

const MINUTE_MS = 60_000;

/** How long ago something was, such as "2 days ago"; within the last minute it was just now. */
export function useWhen(nowMs: number): (atMs: number) => string {
  const t = useTranslations('workStatus.startWork.pane');
  const format = useFormatter();
  return (atMs) => (nowMs - atMs < MINUTE_MS ? t('now') : format.relativeTime(new Date(atMs), { now: nowMs, style: 'narrow' }));
}
