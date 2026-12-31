import { useEffect, useState, useSyncExternalStore } from 'react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { MOTION } from '@/shared/motion';

import { isPutAway, PUT_AWAY_AFTER_MS, type TaskRest } from '../../../../model/work/put-away';
import { useWindowInFront } from '../../use-window-in-front';
import { putAwayAfter } from '../list-view';
import { firstSights } from './first-sights';
import { nextPutAway, type PutAway } from './put-away-state';

/** Long enough to read the name and the time of what went. */
const SHOWN_MS = 3000;
const PHASE_MS = { leaves: (MOTION.settle.duration + MOTION.slow.duration) * 1000, shown: SHOWN_MS, shuts: MOTION.settle.duration * 1000 };

/** How the list last stood, for coming back before Monitor has read who works; `null` since Atlas opened. */
let lastAway: readonly string[] | null = null;

export interface PutAwayParts {
  /** The tasks that rest, by key. */
  rests: ReadonlyMap<string, TaskRest>;
  listed: ReadonlySet<string>;
  /** The tasks that stand in full whatever their clock says: one with a word of its own, one the person keeps. */
  standing: ReadonlySet<string>;
  /** The open one, which stands in full too unless it was opened where it is seen in the line. */
  chosen: string | null;
  isSeenInLine: (key: string, away: readonly string[]) => boolean;
  /** The tasks no agent runs in. */
  ended: ReadonlySet<string>;
  held: boolean;
  nowMs: number;
  /** Who works is read. */
  isRead: boolean;
  /** What came of the tasks is read. */
  areEndsTold: boolean;
}

/** Which tasks stand in the line of their project, and which of them go there now. */
export function usePutAway({ rests, listed, standing: always, chosen, isSeenInLine, ended, held, nowMs, isRead, areEndsTold }: PutAwayParts): Pick<PutAway, 'away' | 'move'> {
  const afterMs = PUT_AWAY_AFTER_MS[putAwayAfter.use()];
  const isInFront = useWindowInFront();
  const isReduced = usePrefersReducedMotion();
  const sights = useSyncExternalStore(firstSights.subscribe, firstSights.read);
  const isKnown = isRead && areEndsTold;
  useEffect(() => {
    if (isInFront && isKnown) firstSights.see(rests, Date.now());
  });
  const [kept, setKept] = useState<PutAway>({ away: [], move: null, wasKnown: false });
  const before = kept.wasKnown ? kept.away : (lastAway ?? kept.away);
  const standing = chosen === null || (before.includes(chosen) && isSeenInLine(chosen, before)) ? always : new Set([...always, chosen]);
  // Before Monitor has read who waits, an agent may do so though it answered long ago. As Atlas opens none runs in a task that ended.
  const mayGo = (key: string) => !standing.has(key) && (isRead || (lastAway ? lastAway.includes(key) : ended.has(key)));
  const wanted = new Set([...rests].flatMap(([key, rest]) => (mayGo(key) && isPutAway(rest, { afterMs, sight: sights.get(key), nowMs }) ? [key] : [])));
  if (!isRead) lastAway?.forEach((key) => standing.has(key) || wanted.add(key));
  const now = nextPutAway(kept, { wanted, listed, held, isInFront, isKnown, isMoving: !isReduced });
  if (now !== kept) setKept(now);
  const { away, move } = now;
  useEffect(() => {
    if (isRead) lastAway = away;
  }, [away, isRead]);
  const isWaiting = move?.phase === 'shown' && held;
  useTimeout(() => setKept((before) => ({ ...before, move: before.move === null || before.move.phase === 'shuts' ? null : { ...before.move, phase: before.move.phase === 'leaves' ? 'shown' : 'shuts' } })), move === null || isWaiting ? null : { after: PHASE_MS[move.phase] });
  return { away, move };
}
