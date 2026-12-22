import { useState } from 'react';

import { usePageVisible } from '../../model/use-visible-clock';

/**
 * `value`, or the one it had when `frozen` began; `take` moves a frozen one on to now. A hidden page
 * freezes nothing, so what it forgets is not kept here.
 */
export function useFrozen<T>(value: T, asked: boolean): [shown: T, take: () => void] {
  const frozen = usePageVisible() && asked;
  const [kept, setKept] = useState<{ value: T } | null>(null);
  if (frozen && kept === null) setKept({ value });
  if (!frozen && kept !== null) setKept(null);
  return [frozen && kept ? kept.value : value, () => setKept({ value })];
}
