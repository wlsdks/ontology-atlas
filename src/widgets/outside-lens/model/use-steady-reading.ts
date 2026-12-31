import { useEffect, useState } from 'react';

import { useDelayedVisible } from '@/shared/lib/render-timing/use-presence';
import { holdFor } from '@/shared/lib/scheduling/delays';

import type { LensStand } from './lens-stand';

const SHOWN_AFTER_MS = 200;
const STAYS_MS = 400;

/** Says nothing of a reading that ends at once, and keeps one it told of long enough to be read. */
export function useSteadyReading(now: LensStand): { stand: LensStand; isQuiet: boolean } {
  const isReading = now.kind === 'reading';
  const isNoticed = useDelayedVisible(isReading, SHOWN_AFTER_MS);
  const [phase, setPhase] = useState<'quiet' | 'just-shown' | 'shown'>('quiet');
  if (phase === 'quiet' && isNoticed) setPhase('just-shown');
  if (phase === 'shown' && !isReading) setPhase('quiet');
  useEffect(() => (phase === 'just-shown' ? holdFor(() => setPhase('shown'), STAYS_MS) : undefined), [phase]);
  const isHeld = !isReading && phase === 'just-shown';
  return { stand: isHeld ? { kind: 'reading', progress: null } : now, isQuiet: isReading && phase === 'quiet' };
}
