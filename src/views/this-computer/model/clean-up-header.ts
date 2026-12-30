import type { BuildOutputClearing } from '@/shared/contract/work-status';
import { canPutBack, gainedGb, isCleanupBusy, putBackAsked, putBackCount, type CleanupState } from '@/widgets/work-monitor';

import { sumGb, type CleanUpRows } from './clean-up-rows';
import type { CleanUpRun } from './clean-up-run';
import { cacheStanding, mergedStanding, turnOf } from './clean-up-turns';

/** How many of each the press takes. */
export interface Takes {
  trees: number;
  branches: number;
  caches: number;
}

export const takesMerged = ({ trees, branches }: Takes): boolean => trees + branches > 0;

/** What else the page offers while no press of it goes on. */
interface Offers {
  /** Nothing merged stands, by an `origin` that may have moved on. */
  canFetch: boolean;
  isFetching: boolean;
  hasFetchFailed: boolean;
  /** A cleanup that ended before can still be undone. */
  canPutBack: boolean;
}

/** What the head of the area says and offers. */
export type HeaderState =
  | { kind: 'measuring'; canPutBack: boolean }
  | { kind: 'unread' | 'checking' | 'stopping' | 'awaiting' | 'puttingBack' }
  | ({ kind: 'nothing' } & Offers)
  /** `sizeGb` 0: what goes frees less than 1 GB. */
  | ({ kind: 'ready'; sizeGb: number; hasFoundMore: boolean; takes: Takes } & Offers)
  /** `turn` is `null` for one that was not pressed on this page; `isByRule`: nobody pressed it. */
  | { kind: 'working'; act: 'removing' | 'clearing'; turn: { at: number; of: number } | null; canStop: boolean; isByRule: boolean }
  | {
      kind: 'ended';
      /** `null`: nothing was deleted, and `failed` says what would not go. */
      gainedGb: number | null;
      /** Something was deleted, and the disk did not say what came back. */
      isGainUnread: boolean;
      /** The worktrees that went whole. */
      removed: number;
      failed: 'cache' | 'removal' | null;
      /** The person stopped it before all of it went. */
      isStopped: boolean;
      /** Sizes were known no more at the press, so nothing of them was cleared: they are read again, or were. */
      sizes: 'reading' | 'readAgain' | null;
      /** What failed can be tried again; what was read again can go; what a stop left can go on, `hasMerged` with worktrees or branches in it. */
      left: { why: 'failed' | 'stopped' | 'changed'; sizeGb: number; hasMerged: boolean } | null;
      canPutBack: boolean;
      putBack: { count: number; total: number } | null;
    };

export interface HeaderFacts {
  /** The first answer of the disk came. */
  isAnswered: boolean;
  isMeasuring: boolean;
  rows: CleanUpRows;
  run: CleanUpRun | null;
  /** A press in another repository goes on. */
  isElsewhere: boolean;
  cleanup: CleanupState;
  /** What the disk tells of a clear, pressed here or not. */
  clearing: Pick<BuildOutputClearing, 'phase'> | null;
  isRuleOn: boolean;
  hasFoundMore: boolean;
  /** The repository on the page. */
  root: string;
  hasOrigin: boolean;
  /** The fetch that a person pressed. */
  fetch: 'none' | 'running' | 'failed';
}

function endedState(run: CleanUpRun, cleanup: CleanupState): HeaderState {
  const own = run.removal;
  const turns = [...run.turns.values()];
  const isHere = cleanup.root === run.root;
  // Where this press removed nothing, the removal before it can still come back.
  const back = isHere && cleanup.putBack !== 'none' ? cleanup : own;
  if (back?.putBack === 'running') return { kind: 'puttingBack' };
  const open = [...run.rows.cache, ...run.rows.others].filter(({ id }) => ['failed', 'waiting'].includes(run.turns.get(id)?.status ?? 'waiting'));
  const isNotYet = (row: { planKey: string | null; bytes: number | null | undefined }) => mergedStanding(row, own, true).says === 'notYet';
  const merged = own === null ? [] : run.rows.merged.filter(isNotYet);
  const hasMerged = merged.length > 0 || (own !== null && run.rows.branches.some(({ planKey }) => isNotYet({ planKey, bytes: 0 })));
  const sizeGb = sumGb(merged) + open.reduce((sum, row) => sum + cacheStanding(row, run.turns.get(row.id)).leftGb, 0);
  const hasFailed = open.some(({ id }) => run.turns.get(id)?.status === 'failed');
  const hasRemoved = own?.rows.some(({ status }) => status !== 'kept' && status !== 'waiting') ?? false;
  const hasCleared = turns.some(({ hasCleared, wentBytes }) => hasCleared || wentBytes > 0);
  const isReading = turns.some(({ status }) => status === 'changed');
  const isReadAgain = open.some(({ id }) => run.turns.get(id)?.isRemeasured);
  const hasLeft = hasMerged || open.length > 0;
  // A stop that came too late left nothing: what failed or changed was not left by it.
  const isStopped = run.isStopWanted && (hasMerged || open.some(({ id }) => { const turn = run.turns.get(id); return turn?.status !== 'failed' && !turn?.isRemeasured; }));
  return {
    kind: 'ended',
    isStopped,
    sizes: isReading ? 'reading' : isReadAgain ? 'readAgain' : null,
    gainedGb: hasRemoved || hasCleared ? gainedGb(run.gainedBytes ?? 0) : null,
    isGainUnread: (hasRemoved || hasCleared) && run.gainedBytes === null,
    removed: own?.rows.filter(({ status }) => status === 'removed').length ?? 0,
    failed: hasFailed ? 'cache' : own?.phase === 'failed' ? 'removal' : null,
    left: hasLeft && !isReading ? { why: hasFailed ? 'failed' : isReadAgain && !isStopped ? 'changed' : 'stopped', sizeGb, hasMerged } : null,
    canPutBack: isHere && canPutBack(cleanup),
    putBack: back?.putBack === 'done' ? { count: putBackCount(back), total: putBackAsked(back) } : null,
  };
}

function runState(run: CleanUpRun, { cleanup, clearing }: HeaderFacts): HeaderState {
  const own = run.removal;
  const working = (act: 'removing' | 'clearing'): HeaderState => ({ kind: 'working', act, turn: turnOf(run.rows, run.turns, own), canStop: true, isByRule: false });
  if (run.phase === 'ended') return endedState(run, cleanup);
  if (run.phase === 'removing' && run.isStopWanted) return { kind: 'stopping' };
  if (run.phase === 'removing') return own?.phase === 'removing' || own?.phase === 'done' ? working('removing') : { kind: 'checking' };
  if (run.phase === 'clearingOthers') return run.isStopWanted ? { kind: 'stopping' } : working('clearing');
  if (clearing?.phase === 'awaiting-space') return { kind: 'awaiting' };
  if (run.phase === 'settling') return run.turns.size === 0 && run.isStopWanted ? { kind: 'stopping' } : { kind: 'awaiting' };
  return run.isStopWanted || clearing?.phase === 'stopping' ? { kind: 'stopping' } : working('clearing');
}

export function headerStateOf(facts: HeaderFacts): HeaderState {
  const { isAnswered, isMeasuring, rows, run, isElsewhere, cleanup, clearing, isRuleOn, hasFoundMore, root, hasOrigin, fetch } = facts;
  if (run) return runState(run, facts);
  if (isCleanupBusy(cleanup)) return cleanup.putBack === 'running' ? { kind: 'puttingBack' } : { kind: 'working', act: 'removing', turn: null, canStop: false, isByRule: false };
  if (clearing?.phase === 'awaiting-space') return { kind: 'awaiting' };
  if (clearing?.phase === 'stopping') return { kind: 'stopping' };
  if (clearing) return { kind: 'working', act: 'clearing', turn: null, canStop: !isRuleOn, isByRule: isRuleOn };
  if (isElsewhere) return { kind: 'working', act: 'clearing', turn: null, canStop: false, isByRule: false };
  if (!isAnswered) return { kind: 'unread' };
  const canUndo = cleanup.root === root && canPutBack(cleanup);
  if (isMeasuring) return { kind: 'measuring', canPutBack: canUndo };
  const hasMerged = rows.merged.length + rows.branches.length > 0;
  const takes = { trees: rows.merged.length, branches: rows.merged.filter(({ branch }) => branch !== null).length + rows.branches.length, caches: rows.cache.length + rows.others.length };
  const offers = { canFetch: !hasMerged && hasOrigin, isFetching: fetch === 'running', hasFetchFailed: fetch === 'failed', canPutBack: canUndo };
  if (!hasMerged && rows.cache.length + rows.others.length === 0) return { kind: 'nothing', ...offers };
  return { kind: 'ready', sizeGb: sumGb(rows.merged) + sumGb(rows.cache) + sumGb(rows.others), hasFoundMore, takes, ...offers };
}
