import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import type { AgentActivity } from '@/shared/lib/work-status/signals/running-board';
import { stepAgeOf, type StepAgeText } from '@/shared/lib/work-status/signals/step-age';

import { usePageVisible } from '../../model/use-visible-clock';

export function useAgeWords(): (text: StepAgeText) => string {
  const t = useTranslations('workStatus');
  return text => t(text.key, text.values);
}

/**
 * The time since `sinceMs` in words, such as "19 s" or "4 min": seconds in an `active` first
 * minute, else whole minutes. It moves on its own while the page is shown.
 */
export function useAge(sinceMs: number, activity: AgentActivity, nowMs: number): string {
  const words = useAgeWords();
  const visible = usePageVisible();
  const [tickMs, setTickMs] = useState(0);
  const age = stepAgeOf(sinceMs, Math.max(nowMs, tickMs), activity);
  useTimeout(() => setTickMs(Date.now()), visible ? { at: age.nextChangeAtMs } : null);
  return words(age.text);
}
