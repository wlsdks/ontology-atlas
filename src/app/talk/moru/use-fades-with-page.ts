import { useState, useSyncExternalStore } from 'react';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { screenPathOf } from '@/shared/lib/navigation/app-address';
import { keepsRoute } from '@/shared/lib/navigation/nav-destination';
import { isRouteCrossfadeRunning, subscribeRouteCrossfade, useCrossfadeTarget } from '@/shared/lib/navigation/route-crossfade';

/** The screens that offer the talk a place, as `useTalkScreen` is called on them. */
const SCREENS_WITH_TALK = [DESTINATION_ADDRESS.map].map(screenPathOf);

const no = () => false;

/** Whether Moru goes with the page that leaves or comes with the one that arrives: the screen on its other side has no place for him. */
export function useFadesWithPage(): boolean {
  const isRunning = useSyncExternalStore(subscribeRouteCrossfade, isRouteCrossfadeRunning, no);
  const target = useCrossfadeTarget();
  // He is mounted in the middle of a crossfade only by the page that arrives.
  const [fades, setFades] = useState(isRunning);
  const isLeaving = target !== null && !SCREENS_WITH_TALK.some((screen) => keepsRoute(screen, target));
  const next = isRunning && (fades || isLeaving);
  if (next !== fades) setFades(next);
  return next;
}
