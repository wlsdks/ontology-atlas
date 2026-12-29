import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';

/** How long ago `sinceMs` is, as Work words it: seconds in the first minute, then whole minutes. It moves on by itself. */
export function useSince(sinceMs: number): string {
  const t = useTranslations('workStatus');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const { text, nextChangeAtMs } = stepAgeOf(sinceMs, nowMs, 'active');
  useTimeout(() => setNowMs(Date.now()), { at: nextChangeAtMs });
  return t(text.key, text.values);
}
