import { useTranslations } from 'use-intl';

import { useClockTime } from '@/shared/lib/locale-text/use-clock-time';

import type { LimitRest } from '../../../model/talk/limit-rest';

/** What the row of a task says while it rests at the limit. */
export function useLimitRowWords(rest: LimitRest | null, nowMs: number): string | null {
  const t = useTranslations('workStatus.conversation.limit.row');
  const clock = useClockTime(nowMs);
  if (rest === null) return null;
  return rest.is === 'waits' ? t('waits', { time: clock(rest.untilMs) }) : t(rest.is);
}
