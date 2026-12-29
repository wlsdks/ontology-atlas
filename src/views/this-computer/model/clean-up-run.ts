import { useSyncExternalStore } from 'react';

import type { FolderTurn } from '@/shared/lib/work-status/tauri-build-output';
import { followCleanup, freeOnceSettled, IDLE_CLEANUP, pressClear, removeShown, rereadWorktrees, type CleanupState } from '@/widgets/work-monitor';

import { mergedKeys, type CleanUpRows } from './clean-up-rows';
import { turnsAgain, turnsEndAs, waitingTurns, withTurn, type CacheTurns } from './clean-up-turns';

/** One press on the page: the merged go first, then the build cache of the rest. */
export interface CleanUpRun {
  root: string;
  /** As they stood at the press: nothing changes place while it clears. */
  rows: CleanUpRows;
  phase: 'removing' | 'clearing' | 'settling' | 'ended';
  /** The removal of this press as it was told last, whoever lets it go meanwhile; `null` where nothing merged was asked for. */
  removal: CleanupState | null;
  turns: CacheTurns;
  /** `null` where the disk is not told. */
  freeBeforeBytes: number | null;
  /** What the disk told last. */
  freeBytes: number | null;
  /** How much free space grew; `null` until the disk was asked after the end. */
  gainedBytes: number | null;
}

interface Kept {
  run: CleanUpRun | null;
  /** The repository in which the last press found merged work that the page had not shown, and removed nothing. */
  foundMoreIn: string | null;
  /** Counts what makes the plan on the page untrue. */
  planChanges: number;
}

/** Kept beside the page: a press goes on when the person looks at another tab. */
let kept: Kept = { run: null, foundMoreIn: null, planChanges: 0 };
const listeners = new Set<() => void>();
const set = (next: Partial<Kept>) => {
  kept = { ...kept, ...next };
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const current = () => kept;

const change = (patch: Partial<CleanUpRun>) => {
  if (kept.run) set({ run: { ...kept.run, ...patch } });
};

const isUnderWay = () => kept.run !== null && kept.run.phase !== 'ended';

async function clearCache(root: string): Promise<void> {
  change({ phase: 'clearing' });
  const worktreeIds = [...(kept.run?.turns ?? [])].flatMap(([id, { status }]) => (status === 'waiting' ? [id] : []));
  let offered: readonly string[] = [];
  const onTurn = (turn: FolderTurn) => {
    offered = turn.worktreeIds;
    const { run } = kept;
    if (!run) return;
    const told = turn.became?.kind === 'done' ? turn.became.did.freeBytes : null;
    const freeBytes = told ?? run.freeBytes;
    change({ freeBytes, turns: withTurn(run.turns, run.rows.cache, turn, (freeBytes ?? 0) - (run.freeBytes ?? 0)) });
  };
  const came = await pressClear('whole-profile', { root, worktreeIds, onTurn });
  if (!kept.run) return;
  const { turns } = kept.run;
  // A row without a folder in the offer can no longer be cleared.
  if (came === 'began') change({ turns: turnsEndAs(turns, 'stays', (id) => !offered.includes(id)) });
  else if (came === 'nothing' || came === 'refused') change({ turns: turnsEndAs(turns, came === 'nothing' ? 'stays' : 'failed') });
}

async function settle(root: string): Promise<void> {
  change({ phase: 'settling' });
  const free = await freeOnceSettled(root);
  const { run } = kept;
  rereadWorktrees();
  if (!run) return;
  const freeBytes = free ?? run.freeBytes;
  change({ phase: 'ended', freeBytes, gainedBytes: Math.max(0, (freeBytes ?? 0) - (run.freeBeforeBytes ?? 0)) });
}

let unfollow = () => {};

/** The page is the plan: one press removes the merged it shows, and clears the build cache it shows. */
export async function pressCleanUp(root: string, rows: CleanUpRows, freeBytes: number | null): Promise<void> {
  if (isUnderWay()) return;
  const keys = mergedKeys(rows);
  const hasRemoval = keys.size > 0;
  unfollow();
  set({ foundMoreIn: null, run: { root, rows, phase: 'removing', removal: hasRemoval ? IDLE_CLEANUP : null, turns: waitingTurns(rows.cache), freeBeforeBytes: freeBytes, freeBytes, gainedBytes: null } });
  if (hasRemoval) {
    // Work may close the one cleanup there is, or begin another: those are not this one.
    unfollow = followCleanup((now) => {
      if (now.isOnPage && now.root === root) change({ removal: now });
    });
    const removal = await removeShown(root, keys);
    if (removal.came !== 'over') {
      set({ run: null, foundMoreIn: removal.came === 'foundMore' ? root : null, planChanges: kept.planChanges + 1 });
      return;
    }
    if (removal.free) change({ freeBeforeBytes: freeBytes ?? removal.free.before, freeBytes: removal.free.after });
  }
  if (rows.cache.length > 0) await clearCache(root);
  await settle(root);
}

/** Clears again what of the build cache failed or was not reached. */
export async function pressAgain(): Promise<void> {
  const { run } = kept;
  if (run?.phase !== 'ended') return;
  change({ turns: turnsAgain(run.turns), gainedBytes: null });
  await clearCache(run.root);
  await settle(run.root);
}

/** The page is left: what ended is over, and what goes on is told when the person comes back. */
export function leaveCleanUp(): void {
  if (isUnderWay()) return;
  unfollow();
  if (kept.run || kept.foundMoreIn) set({ run: null, foundMoreIn: null, planChanges: kept.planChanges + 1 });
}

/** `isElsewhere`: a press in another repository goes on, and this computer clears for one at a time. */
export function useCleanUpRun(root: string): { run: CleanUpRun | null; isElsewhere: boolean; hasFoundMore: boolean; planChanges: number } {
  const { run, foundMoreIn, planChanges } = useSyncExternalStore(subscribe, current, current);
  return { run: run?.root === root ? run : null, isElsewhere: run !== null && run.root !== root && run.phase !== 'ended', hasFoundMore: foundMoreIn === root, planChanges };
}
