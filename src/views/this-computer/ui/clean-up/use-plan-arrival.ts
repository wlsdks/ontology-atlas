import { useEffect, useState } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { holdFor } from '@/shared/lib/scheduling/delays';
import { MOTION } from '@/shared/motion/tokens';

export interface PlanArrival {
  /** Whether the page still draws the counted list. */
  isCounted: boolean;
  /** Whether the plan took the place of a counted list on this visit. */
  hasArrived: boolean;
}

/** When the plan takes the place of the counted list: once every folder is counted, its bar stands and the plan is told. */
export function usePlanArrival({ areSizesKnown, isPlanTold }: { areSizesKnown: boolean; isPlanTold: boolean }): PlanArrival {
  const isReduced = usePrefersReducedMotion();
  const [doBarsStand, setBarsStand] = useState(areSizesKnown);
  const [wasCounted, setWasCounted] = useState(false);
  if (!areSizesKnown && doBarsStand) setBarsStand(false);
  useEffect(() => {
    if (!areSizesKnown || doBarsStand) return undefined;
    return holdFor(() => setBarsStand(true), isReduced ? 0 : MOTION.slow.duration * 1000);
  }, [areSizesKnown, doBarsStand, isReduced]);
  const isCounted = !areSizesKnown || !doBarsStand || !isPlanTold;
  if (isCounted && !wasCounted) setWasCounted(true);
  return { isCounted, hasArrived: !isCounted && wasCounted };
}
