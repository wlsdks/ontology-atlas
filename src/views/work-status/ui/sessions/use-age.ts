import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { stepAgeOf, type StepAgeText } from '@/shared/lib/work-status/signals/step-age';

import { usePageVisible } from '../../model/use-visible-clock';

export function useAgeWords(): (text: StepAgeText) => string {
  const t = useTranslations('workStatus');
  return text => t(text.key, text.values);
}

export interface Age {
  /** Such as "19 s" or "4 min". */
  words: string;
  underOneSecond: boolean;
}

/** The time since `sinceMs`: seconds in the first minute, then whole minutes. It moves on its own while the page is shown. */
export function useAge(sinceMs: number, nowMs: number): Age {
  const words = useAgeWords();
  const visible = usePageVisible();
  const [tickMs, setTickMs] = useState(0);
  const at = Math.max(nowMs, tickMs);
  const age = stepAgeOf(sinceMs, at, 'active');
  useTimeout(() => setTickMs(Date.now()), visible ? { at: age.nextChangeAtMs } : null);
  return { words: words(age.text), underOneSecond: at - sinceMs < 1000 };
}
