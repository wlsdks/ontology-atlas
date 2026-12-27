import { useState } from 'react';

import { useTimeout } from '@/shared/lib/scheduling/use-timeout';

/** A disk that takes longer may never answer, and the person is told what is known: that it is not kept. */
const KEPT_WITHIN_MS = 3000;

/** While the disk has not answered yet, what was known before stands. */
export function useIsNotKept({ isKept }: { isKept: boolean | null }): boolean {
  const known = isKept === null ? null : !isKept;
  const [isNotKept, setIsNotKept] = useState(known === true);
  if (known !== null && known !== isNotKept) setIsNotKept(known);
  useTimeout(() => setIsNotKept(true), known === null ? { after: KEPT_WITHIN_MS } : null);
  return isNotKept;
}
