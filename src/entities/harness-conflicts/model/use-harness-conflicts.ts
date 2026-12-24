import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';

import { countLivePairs } from '@/shared/lib/harness-conflicts/tauri-harness-conflicts';
import { isWorkStatusAvailable, readWorkStatusFingerprint } from '@/shared/lib/work-status/tauri-work-status';

import { conflictsReaderOf, NOTHING_READ, type ConflictsState } from './conflicts-reader';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';

/** How often a visible screen without its own watch stats Git's records; a stat starts no process. */
export const WATCH_INTERVAL_MS = 4000;

/**
 * A digest that could not be taken. It differs from every real one, so a failed stat compares the
 * branches in full, and that read's own failure is what the screen shows instead of a stale count.
 */
const UNREAD_DIGEST = 'unread';

export interface HarnessConflicts extends ConflictsState {
  /** Pairs the tab and Workshop count, or `null` while the latest answer holds none to count. */
  count: number | null;
  /** The repository has two or more worktrees, as far as the latest answer says. */
  drawn: boolean;
  compareAgain: () => void;
}

const NO_REPOSITORY = { subscribe: () => () => undefined, snapshot: () => NOTHING_READ };

/**
 * The colliding branches of one repository, read while the calling screen is shown and again when
 * Git's records change. Workshop already watches those records, so it passes what changes with them
 * as `watched`; a screen that passes nothing is watched here. No screen runs two watches.
 */
export function useHarnessConflicts(repository: string | null, watched?: number): HarnessConflicts {
  const reader = useMemo(() => (repository !== null && isWorkStatusAvailable() ? conflictsReaderOf(repository) : null), [repository]);
  const source = reader ?? NO_REPOSITORY;
  const state = useSyncExternalStore(source.subscribe, source.snapshot, () => NOTHING_READ);

  useEffect(() => reader?.request(), [reader, watched]);

  useEffect(() => {
    if (!reader) return undefined;
    const onVisibility = () => reader.request();
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [reader]);

  const watchesHere = watched === undefined;
  useEffect(() => {
    if (!reader || !watchesHere) return undefined;
    let stopped = false;
    let timer: CancelDelay | undefined;
    let seen: string | null = null;
    const tick = async () => {
      if (document.visibilityState === 'visible') {
        const digest = await readWorkStatusFingerprint(reader.repository);
        const next = digest.kind === 'ok' ? digest.value : UNREAD_DIGEST;
        if (stopped) return;
        if (seen !== null && next !== seen) reader.request();
        seen = next;
      }
      timer = pollAgain(() => void tick(), WATCH_INTERVAL_MS);
    };
    void tick();
    return () => {
      stopped = true;
      timer?.();
    };
  }, [reader, watchesHere]);

  const compareAgain = useCallback(() => reader?.request(true), [reader]);
  const { answer, refused } = state;
  return {
    ...state,
    count: answer?.state === 'read' ? countLivePairs(answer) : null,
    drawn: answer !== null && answer.state !== 'oneWorktree' && !refused,
    compareAgain,
  };
}
