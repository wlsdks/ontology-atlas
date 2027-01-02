import { useEffect, useSyncExternalStore } from 'react';

import type { Monitor } from '../monitor-view';
import { checksAfter, NO_CHECKS, withoutPrograms, type CheckRecord } from './check-record';

/** Beside the pages, so that what was seen of a check outlives a visit elsewhere; one repository's at a time. */
let kept: { root: string; record: CheckRecord } = { root: '', record: NO_CHECKS };
const listeners = new Set<() => void>();

function keep(root: string, record: CheckRecord) {
  kept = { root, record };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const recordOf = (root: string) => (kept.root === root ? kept.record : NO_CHECKS);

type Read = Pick<Monitor, 'root' | 'sessions' | 'worktrees' | 'activity' | 'trail' | 'load' | 'nowMs' | 'switches'>;

/** Notes the checks in each reading of `monitor`; lets go of them once steps are switched off or another repository is read. */
export function useNotedChecks({ root, sessions, worktrees, activity, trail, load, nowMs, switches }: Read): void {
  const { sample, begunAfterMs } = load;
  const isOn = switches.steps && switches.list;
  const readsPrograms = switches.load;
  useEffect(() => {
    if (!isOn) {
      if (kept.record !== NO_CHECKS) keep(root, NO_CHECKS);
      return;
    }
    if (trail.status !== 'read' || sessions.length === 0) return;
    const after = checksAfter(recordOf(root), { sessions, hands: trail.hands, worktrees, activity, sample: !readsPrograms || sample === null || begunAfterMs === null ? null : { read: sample, atMs: begunAfterMs }, nowMs });
    keep(root, readsPrograms ? after : withoutPrograms(after));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a reading is noted once, at the clock it came by, and not again with each tick
  }, [isOn, readsPrograms, root, sessions, worktrees, activity, trail, sample, begunAfterMs]);
}

/** The checks noted so far of the repository at `root`. */
export const useCheckRecord = (root: string): CheckRecord => useSyncExternalStore(subscribe, () => recordOf(root), () => NO_CHECKS);
