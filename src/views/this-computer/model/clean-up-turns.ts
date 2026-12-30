import type { FolderTurn } from '@/shared/lib/work-status/tauri-build-output';
import type { CleanupState } from '@/widgets/work-monitor';

import { gbOf, lineOf, wholeGb, type CleanUpRow, type CleanUpRows, type StayLine } from './clean-up-rows';

/** `stays`: what was there at the press is used by now. `partly`: so is some of it. `changed`: its size was known no more, and it is read again. */
export type CacheStatus = 'waiting' | 'clearing' | 'cleared' | 'partly' | 'stays' | 'failed' | 'changed';

/** The build cache of one worktree through the clear, which may turn to several folders of it. */
export interface CacheTurn {
  status: CacheStatus;
  wentBytes: number;
  hasCleared: boolean;
  hasFailed: boolean;
  /** One of its folders was left as it was. */
  hasStayed: boolean;
  /** Its size was read again after a press, which then took nothing. */
  isRemeasured: boolean;
  /** Why it failed, where that was told. */
  code: string | null;
}

export type CacheTurns = ReadonlyMap<string, CacheTurn>;

/** The code of a folder of which some files could not be deleted; Rust names none. */
export const SOME_LEFT = 'some-left';
const WAITING: CacheTurn = { status: 'waiting', wentBytes: 0, hasCleared: false, hasFailed: false, hasStayed: false, isRemeasured: false, code: null };

export const waitingTurns = (rows: readonly Pick<CleanUpRow, 'id'>[]): CacheTurns => new Map(rows.map(({ id }) => [id, WAITING]));

/** What failed or was not reached has its turn again; what went stays gone. */
export const turnsAgain = (turns: CacheTurns): CacheTurns =>
  new Map([...turns].map(([id, turn]) => [id, ['failed', 'waiting'].includes(turn.status) ? { ...turn, status: 'waiting', hasFailed: false, hasStayed: false, isRemeasured: false, code: null } : turn]));

/** Each that waited for a turn that does not come; `code` says why. */
export const turnsEndAs = (turns: CacheTurns, status: 'stays' | 'failed' | 'changed', isMeant: (id: string) => boolean, code: string | null = null): CacheTurns =>
  new Map([...turns].map(([id, turn]) => [id, turn.status === 'waiting' && isMeant(id) ? { ...turn, status, code } : turn]));

/** Each that was read again: it waits for the person's next press where it gives something, stays where not, and failed where no size came. */
export const turnsRemeasured = (turns: CacheTurns, isGiving: ReadonlyMap<string, boolean | null>): CacheTurns =>
  new Map([...turns].map(([id, turn]) => {
    const gives = turn.status === 'changed' ? isGiving.get(id) : undefined;
    if (gives === undefined) return [id, turn];
    return [id, gives === null ? { ...turn, status: 'failed', code: null } : { ...turn, status: gives ? 'waiting' : 'stays', wentBytes: 0, isRemeasured: true }];
  }));

/** One folder's turn. `freedBytes`: how much free space grew since the turn before. */
export function withTurn(turns: CacheTurns, rows: readonly CleanUpRow[], { worktreeIds, n, became }: FolderTurn, freedBytes: number): CacheTurns {
  const id = worktreeIds[n]!;
  const row = rows.find((each) => each.id === id);
  const turn = turns.get(id);
  if (!row || !turn) return turns;
  const next = (change: Partial<CacheTurn>) => new Map(turns).set(id, { ...turn, ...change });
  if (became === null) return next({ status: 'clearing' });
  const isWhole = became.kind === 'done' && became.did.extent === 'whole';
  const isUntouched = became.kind === 'not-done' && became.failure.code !== 'build-output-delete-failed';
  const isStopped = became.kind === 'not-done' && became.failure.code === 'build-output-stopped';
  const hasCleared = turn.hasCleared || isWhole;
  const hasFailed = turn.hasFailed || !(isWhole || isUntouched);
  const hasStayed = turn.hasStayed || (isUntouched && !isStopped);
  const code = became.kind === 'not-done' && !isUntouched ? became.failure.code : became.kind === 'done' && !isWhole ? SOME_LEFT : turn.code;
  const wentBytes = became.kind === 'done' ? Math.min(row.bytes ?? 0, turn.wentBytes + Math.max(0, freedBytes)) : turn.wentBytes;
  const isLast = !worktreeIds.includes(id, n + 1);
  if (!isLast) return next({ hasCleared, hasFailed, hasStayed, code, wentBytes });
  // The disk shows space late, so what went whole is not measured by it.
  if (hasFailed) return next({ status: 'failed', hasCleared, hasFailed, code, wentBytes });
  if (isStopped) return next({ status: 'waiting', hasCleared, wentBytes });
  if (hasCleared && hasStayed) return next({ status: 'partly', hasCleared, hasStayed, wentBytes });
  if (hasCleared) return next({ status: 'cleared', hasCleared, wentBytes: row.bytes ?? 0 });
  return next({ status: 'stays' });
}

export type RowTone = 'goes' | 'stays';

/** How a row stands now: whole GB that went and that are left, and what its second line says instead of its own. */
export interface RowStanding {
  tone: RowTone;
  wentGb: number;
  leftGb: number;
  /** Everything it was to give is gone, a row without a figure included. */
  isGone: boolean;
  /** `notYet`: a stop came before its turn. `partly`: some of its folders stay. `changed`: its size is read again. */
  says: 'removing' | 'clearing' | 'puttingBack' | 'putBack' | 'branchLeft' | 'failed' | 'refused' | 'notYet' | 'partly' | 'changed' | null;
}

type Sized = Pick<CleanUpRow, 'bytes'>;
const standing = (row: Sized, change: Partial<RowStanding> = {}): RowStanding => ({ tone: 'goes', wentGb: 0, leftGb: gbOf(row), isGone: false, says: null, ...change });
const gone = (row: Sized, says: RowStanding['says'] = null) => standing(row, { wentGb: gbOf(row), leftGb: 0, isGone: true, says });

/** One that nothing is taken from. */
export const staysStanding = (row: CleanUpRow): RowStanding => standing(row, { tone: 'stays' });

export function cacheStanding(row: CleanUpRow, turn: CacheTurn | undefined, hasEnded = false): RowStanding {
  if (!turn) return standing(row);
  if (turn.status === 'cleared') return gone(row);
  if (turn.status === 'stays') return standing(row, { tone: 'stays', says: 'refused' });
  if (turn.status === 'changed') return standing(row, { tone: 'stays', says: 'changed' });
  const wentGb = Math.min(gbOf(row), wholeGb(turn.wentBytes));
  if (turn.status === 'partly') return standing(row, { tone: 'stays', says: 'partly', wentGb, leftGb: gbOf(row) - wentGb });
  return standing(row, { wentGb, leftGb: gbOf(row) - wentGb, says: turn.status === 'clearing' ? 'clearing' : turn.status === 'failed' ? 'failed' : hasEnded && !turn.isRemeasured ? 'notYet' : null });
}

/** What a row still gives, drawn between what stays and what is free. */
const givesGb = ({ tone, leftGb }: RowStanding): number => (tone === 'goes' ? leftGb : 0);

const STOPPED = 'cleanup-stopped';
const hasNotBegun = (cleanup: CleanupState | null) => cleanup === null || cleanup.phase === 'fetching' || cleanup.phase === 'confirm' || cleanup.phase === 'idle';

/** How one merged worktree or branch stands in the cleanup of this page, `null` before that began; `hasEnded`: the whole press is over. */
export function mergedStanding(row: Pick<CleanUpRow, 'planKey' | 'bytes'>, cleanup: CleanupState | null, hasEnded = false): RowStanding {
  if (cleanup === null || hasNotBegun(cleanup)) return standing(row, { says: hasEnded ? 'notYet' : null });
  const found = cleanup.rows.find(({ item }) => item.key === row.planKey);
  if (!found) return cleanup.phase === 'failed' ? standing(row, { says: 'failed' }) : standing(row, { tone: 'stays', says: 'refused' });
  switch (found.status) {
    case 'waiting':
      return standing(row, cleanup.phase === 'failed' ? { says: 'failed' } : {});
    case 'removing':
      return standing(row, { says: 'removing' });
    case 'removed':
    case 'gone':
      return gone(row);
    case 'branchLeft':
      return gone(row, 'branchLeft');
    case 'puttingBack':
      return gone(row, 'puttingBack');
    case 'putBack':
    case 'settingsStopped':
    case 'filesHeld':
      // Its folder is back, but not the build output that made its size.
      return standing(row, { tone: 'stays', leftGb: 0, says: 'putBack' });
    case 'stillStands':
      return standing(row, { tone: 'stays' });
    case 'kept':
      return found.code === STOPPED ? standing(row, { says: 'notYet' }) : standing(row, { tone: 'stays', says: 'refused' });
    case 'folderLeft':
    case 'unknown':
      return standing(row, { says: 'failed' });
    case 'notPutBack':
    case 'folderTaken':
    case 'folderStopped':
    case 'leftUnknown':
      return gone(row, 'refused');
  }
}

/** One row's share of the disk. */
export interface DiskPart {
  id: string;
  /** What it was to give. */
  wholeGb: number;
  leftGb: number;
  isKept: boolean;
}
export const diskPart = (row: CleanUpRow, now: RowStanding): DiskPart => ({ id: row.id, wholeGb: gbOf(row), leftGb: givesGb(now), isKept: now.tone === 'stays' });

/**
 * What stays, in whole GB. The disk shows freed space late, so while a press goes on it is told from the free space of
 * before; then it is what the disk uses now, but what can still go.
 */
export function staysGbOf(parts: readonly DiskPart[], { totalGb, freeGb, freeAtPressGb, isRunning }: { totalGb: number; freeGb: number; freeAtPressGb: number; isRunning: boolean }): number {
  const goes = parts.reduce((sum, { wholeGb, leftGb, isKept }) => sum + (isRunning ? (isKept ? 0 : wholeGb) : leftGb), 0);
  return Math.max(0, totalGb - (isRunning ? freeAtPressGb : freeGb) - goes);
}

const HAS_ENDED: ReadonlySet<CacheStatus> = new Set(['cleared', 'partly', 'stays', 'failed', 'changed']);

/** Which line of the press has its turn, from 1, of how many. */
export function turnOf({ merged, branches, cache, others }: CleanUpRows, turns: CacheTurns, cleanup: CleanupState | null): { at: number; of: number } {
  const isOver = (key: string | null) => {
    const status = cleanup?.rows.find(({ item }) => item.key === key)?.status;
    return cleanup?.phase === 'done' || cleanup?.phase === 'nothing' || cleanup?.phase === 'failed' || (status !== undefined && status !== 'waiting' && status !== 'removing');
  };
  const ended = [...merged, ...branches].filter(({ planKey }) => isOver(planKey)).length
    + [...cache, ...others].filter(({ id }) => HAS_ENDED.has(turns.get(id)?.status ?? 'waiting')).length;
  const of = merged.length + branches.length + cache.length + others.length;
  return { at: Math.min(of, ended + 1), of };
}

/** A refused row's own reason, where the fetch told one that the page did not know. */
export function fetchedLine(row: Pick<CleanUpRow, 'planKey'>, cleanup: CleanupState | null): StayLine {
  return lineOf(cleanup?.plan?.kept.find(({ item }) => item.key === row.planKey)?.reason ?? null);
}
