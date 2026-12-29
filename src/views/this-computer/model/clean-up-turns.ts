import type { FolderTurn } from '@/shared/lib/work-status/tauri-build-output';
import type { CleanupState } from '@/widgets/work-monitor';

import { gbOf, wholeGb, type CleanUpRow, type CleanUpRows, type StayLine } from './clean-up-rows';

/** `stays`: what was there at the press is used by now. */
export type CacheStatus = 'waiting' | 'clearing' | 'cleared' | 'stays' | 'failed';

/** The build cache of one worktree through the clear, which may turn to several folders of it. */
export interface CacheTurn {
  status: CacheStatus;
  wentBytes: number;
  hasCleared: boolean;
  hasFailed: boolean;
}

export type CacheTurns = ReadonlyMap<string, CacheTurn>;

const WAITING: CacheTurn = { status: 'waiting', wentBytes: 0, hasCleared: false, hasFailed: false };

export const waitingTurns = (rows: readonly CleanUpRow[]): CacheTurns => new Map(rows.map(({ id }) => [id, WAITING]));

/** What failed or was not reached has its turn again; what went stays gone. */
export const turnsAgain = (turns: CacheTurns): CacheTurns =>
  new Map([...turns].map(([id, turn]) => [id, turn.status === 'cleared' || turn.status === 'stays' ? turn : { ...turn, status: 'waiting', hasFailed: false }]));

/** Each that waited for a turn that does not come. */
export const turnsEndAs = (turns: CacheTurns, status: 'stays' | 'failed', isMeant: (id: string) => boolean = () => true): CacheTurns =>
  new Map([...turns].map(([id, turn]) => [id, turn.status === 'waiting' && isMeant(id) ? { ...turn, status } : turn]));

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
  const wentBytes = became.kind === 'done' ? Math.min(row.bytes ?? 0, turn.wentBytes + Math.max(0, freedBytes)) : turn.wentBytes;
  const isLast = !worktreeIds.includes(id, n + 1);
  if (!isLast) return next({ hasCleared, hasFailed, wentBytes });
  // The disk shows space late, so what went whole is not measured by it.
  if (hasFailed) return next({ status: 'failed', hasCleared, hasFailed, wentBytes });
  if (hasCleared) return next({ status: 'cleared', hasCleared, wentBytes: row.bytes ?? 0 });
  return next({ status: isStopped ? 'waiting' : 'stays' });
}

export type RowTone = 'goes' | 'stays';

/** How a row stands now: whole GB that went and that are left, and what its second line says instead of its own. */
export interface RowStanding {
  tone: RowTone;
  wentGb: number;
  leftGb: number;
  /** Everything it was to give is gone, a row without a figure included. */
  isGone: boolean;
  says: 'removing' | 'clearing' | 'puttingBack' | 'failed' | 'refused' | null;
}

const standing = (row: CleanUpRow, change: Partial<RowStanding> = {}): RowStanding => ({ tone: 'goes', wentGb: 0, leftGb: gbOf(row), isGone: false, says: null, ...change });
const gone = (row: CleanUpRow, says: RowStanding['says'] = null) => standing(row, { wentGb: gbOf(row), leftGb: 0, isGone: true, says });

export function cacheStanding(row: CleanUpRow, turn: CacheTurn | undefined): RowStanding {
  if (!turn) return standing(row);
  if (turn.status === 'cleared') return gone(row);
  if (turn.status === 'stays') return standing(row, { tone: 'stays', says: 'refused' });
  const wentGb = Math.min(gbOf(row), wholeGb(turn.wentBytes));
  return standing(row, { wentGb, leftGb: gbOf(row) - wentGb, says: turn.status === 'clearing' ? 'clearing' : turn.status === 'failed' ? 'failed' : null });
}

/** How one merged worktree or branch stands in the cleanup of this page; `null` before it began. */
export function mergedStanding(row: CleanUpRow, cleanup: CleanupState | null): RowStanding {
  if (cleanup === null || cleanup.phase === 'fetching' || cleanup.phase === 'confirm' || cleanup.phase === 'idle') return standing(row);
  const found = cleanup.rows.find(({ item }) => item.key === row.planKey);
  if (!found) return cleanup.phase === 'failed' ? standing(row, { says: 'failed' }) : standing(row, { tone: 'stays', says: 'refused' });
  switch (found.status) {
    case 'waiting':
      return standing(row, cleanup.phase === 'failed' ? { says: 'failed' } : {});
    case 'removing':
      return standing(row, { says: 'removing' });
    case 'removed':
    case 'gone':
    case 'branchLeft':
      return gone(row);
    case 'puttingBack':
      return gone(row, 'puttingBack');
    case 'putBack':
    case 'stillStands':
    case 'settingsStopped':
      return standing(row, { tone: 'stays' });
    case 'kept':
      return standing(row, { tone: 'stays', says: 'refused' });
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

const HAS_ENDED: ReadonlySet<CacheStatus> = new Set(['cleared', 'stays', 'failed']);

/** Which tile has its turn, from 1, of how many; the branches without a worktree stand on one. */
export function turnOf({ merged, branches, cache }: CleanUpRows, turns: CacheTurns, cleanup: CleanupState | null): { at: number; of: number } {
  const isOver = (key: string | null) => {
    const status = cleanup?.rows.find(({ item }) => item.key === key)?.status;
    return cleanup?.phase === 'done' || cleanup?.phase === 'nothing' || cleanup?.phase === 'failed' || (status !== undefined && status !== 'waiting' && status !== 'removing');
  };
  const ended = merged.filter(({ planKey }) => isOver(planKey)).length
    + Number(branches.length > 0 && branches.every(({ planKey }) => isOver(planKey)))
    + cache.filter(({ id }) => HAS_ENDED.has(turns.get(id)?.status ?? 'waiting')).length;
  const of = merged.length + Number(branches.length > 0) + cache.length;
  return { at: Math.min(of, ended + 1), of };
}

/** A refused row's own reason, where the fetch told one that the page did not know. */
export function fetchedLine(row: CleanUpRow, cleanup: CleanupState | null): StayLine {
  const reason = cleanup?.plan?.kept.find(({ item }) => item.key === row.planKey)?.reason ?? null;
  const word = reason?.kind === 'uncommitted' || reason?.kind === 'agent' || reason?.kind === 'terminal' || reason?.kind === 'program' ? reason.kind : 'needsLook';
  return { kind: 'word', word, reason };
}
