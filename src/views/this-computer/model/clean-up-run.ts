import { useSyncExternalStore } from 'react';

import type { FolderTurn } from '@/shared/lib/work-status/tauri-build-output';
import { clearOther, followCleanup, followStops, freeOnceSettled, IDLE_CLEANUP, pressClear, removeShown, rereadWorktrees, type CleanupState } from '@/widgets/work-monitor';

import { mergedKeys, type CleanUpRow, type CleanUpRows, type ClearableOther } from './clean-up-rows';
import { mergedStanding, turnsAgain, turnsEndAs, turnsRemeasured, waitingTurns, withTurn, type CacheTurns } from './clean-up-turns';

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
  /** What the presses before this one gained, where this goes on with what they left. */
  gainedBeforeBytes: number | null;
  /** How much free space grew since the first of them; `null` until the disk was read after the end, and where it did not answer. */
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

const waitingOf = (rows: readonly CleanUpRow[]) => rows.map(({ id }) => id).filter((id) => kept.run?.turns.get(id)?.status === 'waiting');

const takeTurn = (rows: readonly CleanUpRow[], turn: FolderTurn) => {
  const { run } = kept;
  if (!run) return;
  if (turn.became?.kind === 'not-done' && turn.became.failure.code === 'build-output-stopped') change({ isStopWanted: true });
  const told = turn.became?.kind === 'done' ? turn.became.did.freeBytes : null;
  const freeBytes = told ?? run.freeBytes;
  change({ freeBytes, turns: withTurn(run.turns, rows, turn, (freeBytes ?? 0) - (run.freeBytes ?? 0)) });
};

type Came = Awaited<ReturnType<typeof clearOther>>['came'];
const ENDS_AS: Partial<Record<Came, 'stays' | 'failed' | 'changed'>> = { nothing: 'stays', refused: 'failed', changed: 'changed' };
const endAs = (came: Came, code: string | null, isMeant: (id: string) => boolean) => {
  const status = ENDS_AS[came];
  if (kept.run && status) change({ turns: turnsEndAs(kept.run.turns, status, isMeant, code) });
};

async function clearCache({ root, rows: { cache, readingId } }: CleanUpRun): Promise<void> {
  const worktreeIds = waitingOf(cache);
  if (worktreeIds.length === 0 || kept.run?.isStopWanted) return;
  change({ phase: 'clearing' });
  let offered: readonly string[] = [];
  const onTurn = (turn: FolderTurn) => {
    offered = turn.worktreeIds;
    takeTurn(cache, turn);
  };
  const { came, code } = readingId === null ? { came: 'changed' as const, code: null } : await pressClear('whole-profile', { root, readingId, worktreeIds, onTurn });
  if (!kept.run) return;
  if (came === 'stopped') change({ isStopWanted: true });
  const { turns } = kept.run;
  const isAsked = (id: string) => worktreeIds.includes(id);
  // A row without a folder in the offer can no longer be cleared.
  if (came === 'began') change({ turns: turnsEndAs(turns, 'stays', (id) => isAsked(id) && !offered.includes(id)) });
  else endAs(came, code, isAsked);
}

/** One repository after another; what one comes to holds none of the others back.*/
async function clearOthers({ rows: { others } }: CleanUpRun): Promise<void> {
  const waiting = waitingOf(others);
  for (const { path, readingId } of others) {
    if (!waiting.includes(path)) continue;
    if (!kept.run || kept.run.isStopWanted) break;
    change({ phase: 'clearingOthers' });
    // Its folders share its one row, whichever worktree of it they are in.
    const { came, code } = await clearOther(path, readingId, (turn) => takeTurn(others, { ...turn, worktreeIds: turn.worktreeIds.map(() => path) }));
    if (came === 'stopped') change({ isStopWanted: true });
    endAs(came, code, (id) => id === path);
  }
}

async function clearAndSettle(root: string): Promise<void> {
  if (kept.run) await clearCache(kept.run);
  if (kept.run) await clearOthers(kept.run);
  change({ phase: 'settling' });
  const { rows, turns } = kept.run ?? { rows: null, turns: new Map() };
  const hadTurn = (id: string) => !['waiting', 'changed'].includes(turns.get(id)?.status ?? 'waiting') || turns.get(id)?.hasCleared;
  for (const { id } of rows?.others ?? []) if (hadTurn(id)) await freeOnceSettled(id);
  const freeBytes = await freeOnceSettled(root);
  const { run } = kept;
  rereadWorktrees();
  if (!run) return;
  unfollowStops();
  const isGainRead = freeBytes !== null && run.freeBeforeBytes !== null && run.gainedBeforeBytes !== null;
  change({ phase: 'ended', freeBytes, gainedBytes: isGainRead ? run.gainedBeforeBytes! + Math.max(0, freeBytes - run.freeBeforeBytes!) : null });
}

let unfollow = () => {};
let unfollowStops = () => {};
/** Follows every Stop until the press is over; the signal ends its removal. */
const endAtAnyStop = (): AbortSignal => {
  const stop = new AbortController();
  unfollowStops();
  unfollowStops = followStops(() => {
    change({ isStopWanted: true });
    stop.abort();
  });
  return stop.signal;
};

/** The page is the plan: one press removes the merged it shows, and clears the build cache it shows, of `rows.others` too. */
export async function pressCleanUp(root: string, rows: CleanUpRows, freeBytes: number | null, gainedBeforeBytes: number | null = 0): Promise<void> {
  if (isUnderWay()) return;
  const keys = mergedKeys(rows);
  const hasRemoval = keys.size > 0;
  unfollow();
  const signal = endAtAnyStop();
  set({ foundMoreIn: null, run: { root, rows, phase: 'removing', isStopWanted: false, removal: hasRemoval ? IDLE_CLEANUP : null, turns: waitingTurns([...rows.cache, ...rows.others]), freeBeforeBytes: freeBytes, freeBytes, gainedBeforeBytes, gainedBytes: null } });
  // Builds may have taken room since the page read the disk.
  const now = await freeOnceSettled(root);
  if (now !== null) change({ freeBeforeBytes: now, freeBytes: now });
  // The removal would ask the remote first.
  if (hasRemoval && !signal.aborted) {
    // Work may close the one cleanup there is, or begin another: those are not this one.
    unfollow = followCleanup((now) => {
      if (now.isOnPage && now.root === root) change({ removal: now });
    });
    const removal = await removeShown(root, keys, signal);
    if (removal.came === 'foundMore' || removal.came === 'left') {
      unfollowStops();
      set({ run: null, foundMoreIn: removal.came === 'foundMore' ? root : null, planChanges: kept.planChanges + 1 });
      return;
    }
    if (removal.came === 'over' && removal.free) change({ freeBeforeBytes: now ?? freeBytes ?? removal.free.before, freeBytes: removal.free.after });
  }
  await clearAndSettle(root);
}

/** What a stop in the removal left, as a press of its own; what went is no longer in it. */
function rowsLeft({ rows, removal }: CleanUpRun): CleanUpRows {
  const says = (row: Pick<CleanUpRow, 'planKey' | 'bytes'>) => mergedStanding(row, removal, true);
  return {
    ...rows,
    merged: rows.merged.filter((row) => says(row).says === 'notYet'),
    branches: rows.branches.filter(({ planKey }) => says({ planKey, bytes: 0 }).says === 'notYet'),
    kept: [
      ...rows.merged.filter((row) => says(row).says !== 'notYet' && !says(row).isGone).map((row): CleanUpRow => (says(row).says === 'putBack' ? { ...row, line: { kind: 'word', word: 'putBack', reason: null } } : row)),
      ...rows.kept,
    ],
  };
}

/** Goes on with what a stop left, or clears again what of the build cache failed. */
export async function pressAgain(): Promise<void> {
  const { run } = kept;
  if (run?.phase !== 'ended') return;
  const left = rowsLeft(run);
  if (left.merged.length + left.branches.length > 0) return pressCleanUp(run.root, left, run.freeBytes, run.gainedBytes);
  change({ phase: 'clearing', turns: turnsAgain(run.turns), gainedBeforeBytes: run.gainedBytes, gainedBytes: null, isStopWanted: false });
  endAtAnyStop();
  // Builds may have taken room since the last press.
  const freeBytes = await freeOnceSettled(run.root);
  change({ freeBeforeBytes: freeBytes, freeBytes });
  await clearAndSettle(run.root);
}

const isChanged = (id: string) => kept.run?.turns.get(id)?.status === 'changed';

/** Which rows of the ended press have to be read again: the page's own build cache, and other repositories by their path. */
export function sizesWanted(run: CleanUpRun | null): { isOwn: boolean; others: readonly string[] } {
  const isWanted = ({ id }: CleanUpRow) => run?.turns.get(id)?.status === 'changed';
  return { isOwn: run?.rows.cache.some(isWanted) ?? false, others: run?.rows.others.filter(isWanted).map(({ path }) => path) ?? [] };
}

/** The page's own rows as read again: those the press meant alone, at their new size. */
export function takeOwnSizes({ cache, readingId }: CleanUpRows): void {
  const { run } = kept;
  if (!run) return;
  const anew = new Map(cache.map((row) => [row.id, row]));
  const wanted = run.rows.cache.filter(({ id }) => isChanged(id));
  change({
    rows: { ...run.rows, readingId, cache: run.rows.cache.map((row) => (isChanged(row.id) ? (anew.get(row.id) ?? row) : row)) },
    turns: turnsRemeasured(run.turns, new Map(wanted.map(({ id }) => [id, anew.has(id)]))),
  });
}

/** Another repository as read again. `null`: nothing of it can go now. `unread`: no size came. */
export function takeOtherSize(path: string, row: ClearableOther | null | 'unread'): void {
  const { run } = kept;
  if (!run || !isChanged(path)) return;
  const isRead = row !== null && row !== 'unread';
  change({
    rows: { ...run.rows, others: run.rows.others.map((other) => (isRead && other.id === path ? row : other)) },
    turns: turnsRemeasured(run.turns, new Map([[path, row === 'unread' ? null : isRead]])),
  });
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
