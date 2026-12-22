import { useEffect, useState } from 'react';

import { MOTION } from '@/shared/motion/tokens';
import { holdFor } from '@/shared/lib/scheduling/delays';

/** The item that left stays as long as its fade runs: `--motion-fast`, which `motion-swap-out` names. */
const LEAVE_MS = MOTION.fast.duration * 1000;

/** `still`: the first item, simply there; `enter`: fading in over the one that `leave`s. */
export interface StageItem<T> {
  key: string;
  value: T;
  phase: 'still' | 'enter' | 'leave';
}

/**
 * The items the sheet draws: the open one, and for one fade the one it replaced, as it last stood.
 * Items are told apart by key, so a new reading of the same item updates it in place and fades nothing.
 */
export function useStageSwap<T>(key: string, value: T): StageItem<T>[] {
  const [held, setHeld] = useState<{ key: string; value: T; left: { key: string; value: T } | null; swapped: boolean }>({ key, value, left: null, swapped: false });
  if (held.key !== key) setHeld({ key, value, left: { key: held.key, value: held.value }, swapped: true });
  else if (!Object.is(held.value, value)) setHeld({ ...held, value });

  const { left } = held;
  useEffect(() => {
    if (left === null) return undefined;
    return holdFor(() => setHeld((now) => (now.left === left ? { ...now, left: null } : now)), LEAVE_MS);
  }, [left]);

  const open: StageItem<T> = { key, value, phase: held.swapped ? 'enter' : 'still' };
  return left && left.key !== key ? [{ ...left, phase: 'leave' }, open] : [open];
}
