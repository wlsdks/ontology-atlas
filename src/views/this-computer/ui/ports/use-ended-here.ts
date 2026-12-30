import { useState } from 'react';

import type { PortLine, ServerStops } from '@/widgets/work-monitor';

import { endedHereOf, type EndedServer } from '../../model/ports';
import { hasStopped } from './ServerRows';

interface Here {
  root: string;
  /** As it stood when its stop was sent, since the answer keeps no name and no folder. */
  stopping: PortLine | null;
  ended: readonly EndedServer[];
}

/** The servers of `root` that a stop ended while this tab showed, the newest first. */
export function useEndedHere(root: string, stops: ServerStops): readonly EndedServer[] {
  const [kept, setHere] = useState<Here>({ root, stopping: null, ended: [] });
  const here = kept.root === root ? kept : { root, stopping: null, ended: [] };
  const { stopping, ended } = here;
  if (stopping === null) {
    const line = stops.servers?.find((each) => stops.standingOf(each).isStopping);
    if (line) setHere({ ...here, stopping: line });
    return ended;
  }
  const standing = stops.standingOf(stopping);
  if (standing.isStopping) return ended;
  const now = standing.outcome && hasStopped(standing) ? [endedHereOf(stopping, standing.outcome.atMs), ...ended] : ended;
  setHere({ root, stopping: null, ended: now });
  return now;
}
