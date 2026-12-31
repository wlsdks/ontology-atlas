import { useEffect, useState } from 'react';

import { holdFor } from '@/shared/lib/scheduling/delays';
import { MOTION } from '@/shared/motion/tokens';

/** `leaving`: the plan is here, and the counted list goes where it stands. `arriving`: what the plan says comes in at its final place. */
type Stage = 'counted' | 'leaving' | 'arriving' | 'planned';

const FADE: Record<Stage, string> = {
  counted: '',
  leaving: 'opacity-0 transition-opacity duration-[var(--motion-fast)] ease-[var(--motion-ease)]',
  arriving: 'opacity-100 transition-opacity duration-[var(--motion-base)] ease-[var(--motion-ease)]',
  planned: '',
};

export interface PlanArrival {
  /** Whether the page still draws what stood before the plan. */
  isCounted: boolean;
  /** Its parts take their final place while nobody sees them move. */
  isUnseen: boolean;
  fade: string;
}

/** The change from the counted rows to those of the plan: rows would cross each other on the way, so one list fades out and the next one in. */
export function usePlanArrival(isMeasuring: boolean): PlanArrival {
  const [stage, setStage] = useState<Stage>(isMeasuring ? 'counted' : 'planned');
  if (isMeasuring && stage !== 'counted') setStage('counted');
  if (!isMeasuring && stage === 'counted') setStage('leaving');
  useEffect(() => {
    if (stage === 'leaving') return holdFor(() => setStage('arriving'), MOTION.fast.duration * 1000);
    if (stage === 'arriving') return holdFor(() => setStage('planned'), MOTION.base.duration * 1000);
    return undefined;
  }, [stage]);
  return { isCounted: stage === 'counted' || stage === 'leaving', isUnseen: stage === 'arriving', fade: FADE[stage] };
}
