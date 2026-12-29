import { useMemo } from 'react';

import { useThisComputer } from '@/shared/lib/work-status/this-computer';

import { factsOf, toldSample, type Facts } from './computer-use';

/** What the foot of the window already says of the cores and the memory, for as long as a screen's own reading has none. */
export function useToldFacts(): Facts | null {
  const told = useThisComputer(false);
  return useMemo(() => {
    const sample = toldSample(told);
    return sample && factsOf(sample, []);
  }, [told]);
}
