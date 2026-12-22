import { useState } from 'react';

/** `value`, or the one it had when `frozen` began; `take` moves a frozen one on to now. */
export function useFrozen<T>(value: T, frozen: boolean): [shown: T, take: () => void] {
  const [kept, setKept] = useState<{ value: T } | null>(null);
  if (frozen && kept === null) setKept({ value });
  if (!frozen && kept !== null) setKept(null);
  return [frozen && kept ? kept.value : value, () => setKept({ value })];
}
