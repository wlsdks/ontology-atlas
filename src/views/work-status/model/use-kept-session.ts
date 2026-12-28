import { useEffect, useRef } from 'react';

import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { arrivingSession } from '@/shared/lib/navigation/session-arrival';

import type { MonitorAddress } from './monitor-view';

/**
 * Work opened from the menu again shows the session of another terminal that was open when the person left, as it
 * does a task. An address that names a place or a session, or a press in the menu bar, comes first.
 */
export function useKeptSession(root: string, { tab, session }: MonitorAddress, select: (key: string) => void): void {
  const [kept, keep] = useArrivalMemory<string | null>(`work-status:session:${root}`, null);
  const isArriving = useRef(true);
  useEffect(() => {
    const comesBack = isArriving.current && kept !== null && tab === 'sessions' && session === null && arrivingSession.read() === null;
    isArriving.current = false;
    if (comesBack) select(kept);
    else if (tab === 'sessions' && kept !== session) keep(session);
  }, [kept, keep, tab, session, select]);
}
