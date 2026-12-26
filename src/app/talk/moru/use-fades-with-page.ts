import { useState, useSyncExternalStore } from 'react';

import { isRouteCrossfadeRunning, subscribeRouteCrossfade, useCrossfadeTarget } from '@/shared/lib/navigation/route-crossfade';
import { useCommittedAddress } from '@/shared/lib/navigation/use-committed-address';

import { talkPlaceOf } from '../page-talk/screen-places';

const no = () => false;

/**
 * Whether Moru goes with the page that leaves and comes with the one that arrives: the screen on its other
 * side has no place for him, or another. In the open panel he sits at the same spot on every screen.
 */
export function useFadesWithPage(isPanelOpen: boolean): boolean {
  const isRunning = useSyncExternalStore(subscribeRouteCrossfade, isRouteCrossfadeRunning, no);
  const target = useCrossfadeTarget();
  const { pathname } = useCommittedAddress();
  // He is mounted in the middle of a crossfade only by the page that arrives.
  const [fades, setFades] = useState(isRunning);
  const next = target === null ? null : talkPlaceOf(target);
  const isLeaving = target !== null && next !== talkPlaceOf(pathname) && (next === null || !isPanelOpen);
  const keeps = isRunning && (fades || isLeaving);
  if (keeps !== fades) setFades(keeps);
  return keeps;
}
