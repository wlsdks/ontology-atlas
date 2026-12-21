import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import type { AgentActivity } from '@/shared/lib/work-status/signals/running-board';
import { stepAgeOf, type StepAgeText } from '@/shared/lib/work-status/signals/step-age';

import { usePageVisible } from '../../model/use-visible-clock';

/** One time in the time column's words: "19 s", "4 min", "2 h 5 min". */
export function useAgeWords(): (text: StepAgeText) => string {
  const t = useTranslations('workStatus');
  return text => t(text.key, text.values);
}

export type TimeTone = 'live' | 'wait' | 'still';

const TONE_CLASS: Record<TimeTone, string> = {
  live: 'text-[color:var(--color-text-primary)]',
  wait: 'text-[color:var(--color-status-warning)]',
  still: 'text-[color:var(--color-text-tertiary)]',
};

/**
 * How long what a line names has been so, right-aligned in the time column. While its row is
 * active it counts seconds and changes each second; otherwise whole minutes, at most once a minute.
 */
export function StepTime({ sinceMs, tookMs, activity, nowMs, tone }: {
  sinceMs: number;
  /** A finished step: how long it took, which never ticks. */
  tookMs?: number;
  activity: AgentActivity;
  nowMs: number;
  tone: TimeTone;
}) {
  const t = useTranslations('workStatus.age');
  const words = useAgeWords();
  const visible = usePageVisible();
  const [tickMs, setTickMs] = useState(0);
  const age = tookMs === undefined ? stepAgeOf(sinceMs, Math.max(nowMs, tickMs), activity) : stepAgeOf(0, tookMs, activity);
  const next = tookMs === undefined ? age.nextChangeAtMs : null;
  // A hidden page runs no timer; shown again, the read clock moves the time at once.
  useTimeout(() => setTickMs(Date.now()), visible && next !== null ? { at: next } : null);
  return (
    <span data-testid="running-age" className={cn('block truncate text-right tabular-nums', TONE_CLASS[tone])}>
      {t('for', { age: words(age.text) })}
    </span>
  );
}
