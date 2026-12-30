import { useSyncExternalStore } from 'react';

import type { FolderTurn } from '@/shared/lib/work-status/tauri-build-output';
import { clearOther, followCleanup, followStops, freeOnceSettled, IDLE_CLEANUP, pressClear, removeShown, rereadWorktrees, type CleanupState } from '@/widgets/work-monitor';

import { mergedKeys, type CleanUpRow, type CleanUpRows } from './clean-up-rows';
import { turnsAgain, turnsEndAs, waitingTurns, withTurn, type CacheTurns } from './clean-up-turns';

/** One press on the page: the merged go first, then the build cache of the rest, then that of each other repository. */
export interface CleanUpRun {
  root: string;
  /** As they stood at the press: nothing changes place while it clears. */
  rows: CleanUpRows;
  phase: 'removing' | 'clearing' | 'clearingOthers' | 'settling' | 'ended';
  /** The person pressed Stop, here or on another screen: nothing begins after the folder that goes now. */
  isStopWanted: boolean;
  /** The removal of this press as it was told last, whoever lets it go meanwhile; `null` where nothing merged was asked for. */
  removal: CleanupState | null;
  turns: CacheTurns;
  /** `null` where the disk is not told. */
  freeBeforeBytes: number | null;
  /** What the disk told last. */
  freeBytes: number | null;
  /** How much free space grew; `null` until the disk was read after the end, and where it did not answer. */
  gainedBytes: number | null;
}

/** A press whose sizes were known no more: what it freed all the same, and whose are measured again. */
export interface SizesChanged {
  root: string;
  gainedBytes: number | null;
  others: readonly string[];
}

interface Kept {
  run: CleanUpRun | null;
  /** The repository in which the last press found merged work that the page had not shown, and removed nothing. */
  foundMoreIn: string | null;
  changed: SizesChanged | null;
  /** Counts what makes the plan on the page untrue. */
  planChanges: number;
}

/** Kept beside the page: a press goes on when the person looks at another tab. */
let kept: Kept = { run: null, foundMoreIn: null, changed: null, planChanges: 0 };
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

const waitingOf = (rows: readonly CleanUpRow[]) => rows.map(({ id }) => id).filter((id) => kept.run?.turns.get(id)?.status === 'waiting');

const takeTurn = (rows: readonly CleanUpRow[], turn: FolderTurn) => {
  const { run } = kept;
  if (!run) return;
  if (turn.became?.kind === 'not-done' && turn.became.failure.code === 'build-output-stopped') change({ isStopWanted: true });
  const told = turn.became?.kind === 'done' ? turn.became.did.freeBytes : null;
  const freeBytes = told ?? run.freeBytes;
  change({ freeBytes, turns: withTurn(run.turns, rows, turn, (freeBytes ?? 0) - (run.freeBytes ?? 0)) });
};

/** Answers whether the sizes on the page were still known; where not, nothing was cleared. */
async function clearCache({ root, rows: { cache, readingId } }: CleanUpRun): Promise<boolean> {
  const worktreeIds = waitingOf(cache);
  if (worktreeIds.length === 0 || kept.run?.isStopWanted) return true;
  if (readingId === null) return false;
  change({ phase: 'clearing' });
  let offered: readonly string[] = [];
  const onTurn = (turn: FolderTurn) => {
    offered = turn.worktreeIds;
    takeTurn(cache, turn);
  };
  const came = await pressClear('whole-profile', { root, readingId, worktreeIds, onTurn });
  if (!kept.run || came === 'changed') return came !== 'changed';
  if (came === 'stopped') change({ isStopWanted: true });
  const { turns } = kept.run;
  const isAsked = (id: string) => worktreeIds.includes(id);
  // A row without a folder in the offer can no longer be cleared.
  if (came === 'began') change({ turns: turnsEndAs(turns, 'stays', (id) => isAsked(id) && !offered.includes(id)) });
  else if (came === 'nothing' || came === 'refused') change({ turns: turnsEndAs(turns, came === 'nothing' ? 'stays' : 'failed', isAsked) });
  return true;
}

/** One repository after another; what one comes to holds none of the others back. Answers as `clearCache` does. */
async function clearOthers({ rows: { others } }: CleanUpRun): Promise<boolean> {
  let isKnown = true;
  const waiting = waitingOf(others);
  for (const { path, readingId } of others) {
    if (!waiting.includes(path)) continue;
    if (!kept.run || kept.run.isStopWanted) break;
    change({ phase: 'clearingOthers' });
    // Its folders share its one row, whichever worktree of it they are in.
    const came = await clearOther(path, readingId, (turn) => takeTurn(others, { ...turn, worktreeIds: turn.worktreeIds.map(() => path) }));
    if (came === 'changed') isKnown = false;
    if (came === 'stopped') change({ isStopWanted: true });
    if (kept.run && (came === 'nothing' || came === 'refused')) change({ turns: turnsEndAs(kept.run.turns, came === 'nothing' ? 'stays' : 'failed', (id) => id === path) });
  }
  return isKnown;
}

async function clearAndSettle(root: string): Promise<void> {
  const isOwnKnown = kept.run === null || (await clearCache(kept.run));
  const areOthersKnown = kept.run === null || (await clearOthers(kept.run));
  change({ phase: 'settling' });
  const { rows, turns } = kept.run ?? { rows: null, turns: new Map() };
  const hadTurn = (id: string) => turns.get(id)?.status !== 'waiting' || turns.get(id)?.hasCleared;
  for (const { id } of rows?.others ?? []) if (hadTurn(id)) await freeOnceSettled(id);
  const freeBytes = await freeOnceSettled(root);
  const { run } = kept;
  rereadWorktrees();
  if (!run) return;
  unfollowStops();
  const gainedBytes = freeBytes === null || run.freeBeforeBytes === null ? null : Math.max(0, freeBytes - run.freeBeforeBytes);
  if (isOwnKnown && areOthersKnown) return change({ phase: 'ended', freeBytes, gainedBytes });
  // Its rows are no longer what a press would take, so the page is read anew and waits for the person's next press.
  unfollow();
  const hasGained = [...run.turns.values()].some(({ hasCleared, wentBytes }) => hasCleared || wentBytes > 0) || (run.removal?.rows.length ?? 0) > 0;
  set({ run: null, changed: { root, gainedBytes: hasGained ? gainedBytes : null, others: run.rows.others.map(({ path }) => path) }, planChanges: kept.planChanges + 1 });
}

let unfollow = () => {};
let unfollowStops = () => {};
const endAtAnyStop = () => {
  unfollowStops();
  unfollowStops = followStops(() => change({ isStopWanted: true }));
};

/** The page is the plan: one press removes the merged it shows, and clears the build cache it shows, of `rows.others` too. */
export async function pressCleanUp(root: string, rows: CleanUpRows, freeBytes: number | null): Promise<void> {
  if (isUnderWay()) return;
  const keys = mergedKeys(rows);
  const hasRemoval = keys.size > 0;
  unfollow();
  endAtAnyStop();
  set({ foundMoreIn: null, changed: null, run: { root, rows, phase: 'removing', isStopWanted: false, removal: hasRemoval ? IDLE_CLEANUP : null, turns: waitingTurns([...rows.cache, ...rows.others]), freeBeforeBytes: freeBytes, freeBytes, gainedBytes: null } });
  if (hasRemoval) {
    // Work may close the one cleanup there is, or begin another: those are not this one.
    unfollow = followCleanup((now) => {
      if (now.isOnPage && now.root === root) change({ removal: now });
    });
    const removal = await removeShown(root, keys);
    if (removal.came !== 'over') {
      unfollowStops();
      set({ run: null, foundMoreIn: removal.came === 'foundMore' ? root : null, planChanges: kept.planChanges + 1 });
      return;
    }
    if (removal.free) change({ freeBeforeBytes: freeBytes ?? removal.free.before, freeBytes: removal.free.after });
  }
  await clearAndSettle(root);
}

/** Clears again what of the build cache failed or was not reached. */
export async function pressAgain(): Promise<void> {
  const { run } = kept;
  if (run?.phase !== 'ended') return;
  change({ turns: turnsAgain(run.turns), gainedBytes: null, isStopWanted: false });
  endAtAnyStop();
  await clearAndSettle(run.root);
}

/** The page is left: what ended is over, and what goes on is told when the person comes back. */
export function leaveCleanUp(): void {
  if (isUnderWay()) return;
  unfollow();
  if (kept.run || kept.foundMoreIn || kept.changed) set({ run: null, foundMoreIn: null, changed: null, planChanges: kept.planChanges + 1 });
}

/** `isElsewhere`: a press in another repository goes on, and this computer clears for one at a time. */
export function useCleanUpRun(root: string): { run: CleanUpRun | null; isElsewhere: boolean; hasFoundMore: boolean; changed: SizesChanged | null; planChanges: number } {
  const { run, foundMoreIn, changed, planChanges } = useSyncExternalStore(subscribe, current, current);
  return { run: run?.root === root ? run : null, isElsewhere: run !== null && run.root !== root && run.phase !== 'ended', hasFoundMore: foundMoreIn === root, changed: changed?.root === root ? changed : null, planChanges };
}
