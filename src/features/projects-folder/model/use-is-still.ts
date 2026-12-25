import { useEffect, useState } from 'react';

import { deadline } from '@/shared/lib/scheduling/delays';

/** Whether `value` has been the same for `ms`: a look that finds nothing more waits for the disk. */
export function useIsStill(value: unknown, ms: number): boolean {
  const [still, setStill] = useState<{ value: unknown } | null>(null);
  useEffect(() => deadline(() => setStill({ value }), ms), [value, ms]);
  return still !== null && still.value === value;
}
