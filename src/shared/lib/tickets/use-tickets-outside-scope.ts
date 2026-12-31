import { useCallback, useRef, useState } from 'react';

import type { AskedMap, TicketsOutsideScopeOutput, TicketsReadSoFar, TicketsUnread } from '@/shared/contract/tickets';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

import { createLastInTurn } from './last-in-turn';
import { readOutsideScope } from './tauri-tickets';
import { useAskedWhileShown } from './use-asked-while-shown';
import { useSteadyMap } from './use-tickets';

/** Old tickets are read in the background; asked again, the reading goes on. */
export const GO_ON_AFTER_MS = 500;
/** The page knows a map that moved by its next look. */
export const MAP_COMES_AFTER_MS = 1_000;
export const AFTER_A_FAILURE_MS = 10_000;
/** So often is the newest revision refused before the map counts as unread. */
const MOST_REFUSALS = 3;

export type OutsideScopeTold = Extract<TicketsOutsideScopeOutput, { kind: 'told' }>;

/** An answer, with the map it was asked by: folders alone where that is `null`. */
interface ToldBy {
  told: OutsideScopeTold;
  map: AskedMap | null;
  isMapUnread: boolean;
}

export interface OutsideScope {
  /** The last answer, which stays while the next one is on its way. */
  last: ToldBy | null;
  /** How far the first reading came, while there is no answer. */
  progress: TicketsReadSoFar | null;
  /** Why there is none. */
  unread: TicketsUnread | null;
  /** The last question failed, and the answer is from before it. */
  isStale: boolean;
  askAgain: () => void;
}

const NOTHING: Omit<OutsideScope, 'last' | 'askAgain'> = { progress: null, unread: null, isStale: false };
const nameOf = (map: AskedMap | null) => (map ? `${map.openId} ${map.revision} ${map.look}` : null);

/**
 * Where merged work often left its scope. Asked again when `stamp`, that of the repository's list, or the map is
 * another; `map` is `undefined` while the window still opens one, and `stamp` `null` while none is known, and then
 * nothing is asked. An answer by the concepts of another map is none of this one's.
 */
export function useTicketsOutsideScope(repositoryPath: string, map: AskedMap | null | undefined, stamp: string | null): OutsideScope {
  const steadyMap = useSteadyMap(map ?? null);
  const isWaiting = map === undefined || stamp === null;
  const [lastTold, setLast] = useArrivalMemory<ToldBy | null>(`tickets:outside-scope:${repositoryPath}`, null);
  const isOfAnotherMap = map !== null && lastTold !== null && lastTold.map !== null && lastTold.map.openId !== map?.openId;
  const last = isOfAnotherMap ? null : lastTold;
  const [now, setNow] = useState(NOTHING);
  const [unreadMap, setUnreadMap] = useState<string | null>(null);
  const refused = useRef<{ map: string | null; times: number }>({ map: null, times: 0 });
  const [presses, setPresses] = useState(0);
  const [inTurn] = useState(createLastInTurn);
  const shownPath = useLatestRef(repositoryPath);
  const [askedOf, setAskedOf] = useState(repositoryPath);
  if (askedOf !== repositoryPath) {
    setAskedOf(repositoryPath);
    setNow(NOTHING);
    setUnreadMap(null);
  }

  const name = nameOf(steadyMap);
  const isMapUnread = name !== null && name === unreadMap;
  const ask = useCallback(async (): Promise<number | null> => {
    const askedMap = isMapUnread ? null : steadyMap;
    const reply = await inTurn(() => readOutsideScope(repositoryPath, askedMap)).catch(() => 'overtaken' as const);
    // What is said of another repository is not told as this one's.
    if (reply === 'overtaken' || shownPath.current !== repositoryPath) return null;
    if (reply.kind === 'ok') {
      const { value } = reply;
      if (value.kind === 'told') {
        setLast({ told: value, map: askedMap, isMapUnread: isMapUnread || value.map === 'unread' });
        setNow(NOTHING);
        return null;
      }
      if (value.kind === 'reading') {
        setNow({ ...NOTHING, progress: value.progress });
        return GO_ON_AFTER_MS;
      }
      if (value.kind === 'map-moved') {
        refused.current = { map: name, times: refused.current.map === name ? refused.current.times + 1 : 1 };
        if (refused.current.times < MOST_REFUSALS) return MAP_COMES_AFTER_MS;
        setUnreadMap(name);
        return null;
      }
      if (value.why !== 'unreadable') {
        setLast(null);
        setNow({ ...NOTHING, unread: value.why });
        return null;
      }
    }
    setNow({ ...NOTHING, unread: 'unreadable', isStale: true });
    return AFTER_A_FAILURE_MS;
  }, [repositoryPath, steadyMap, name, isMapUnread, inTurn, shownPath, setLast]);
  useAskedWhileShown(isWaiting ? null : ask, `${stamp} ${presses}`);

  const askAgain = useCallback(() => {
    // A map that was refused is asked for once more, or a press would only read the folders again.
    refused.current = { map: null, times: 0 };
    setUnreadMap(null);
    setPresses((times) => times + 1);
  }, []);
  return last ? { ...NOTHING, last, isStale: now.isStale, askAgain } : { ...now, last, askAgain };
}
