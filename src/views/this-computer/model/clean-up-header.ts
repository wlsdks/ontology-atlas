import type { BuildOutputClearing } from '@/shared/contract/work-status';
import { canPutBack, gainedGb, isCleanupBusy, putBackAsked, putBackCount, type CleanupState } from '@/widgets/work-monitor';

import { sumGb, type CleanUpRows } from './clean-up-rows';
import type { CleanUpRun } from './clean-up-run';
import { cacheStanding, turnOf } from './clean-up-turns';

/** What else the page offers while no press of it goes on. */
interface Offers {
  /** Nothing merged stands, by an `origin` that may have moved on. */
  canFetch: boolean;
  isFetching: boolean;
  hasFetchFailed: boolean;
  /** The sizes were no longer true at the last press, so they were read again; what it freed all the same, else 0. */
  changedAfterGb: number | null;
  /** A cleanup that ended before can still be undone. */
  canPutBack: boolean;
}

/** What the head of the area says and offers. */
export type HeaderState =
  | { kind: 'measuring'; canPutBack: boolean }
  | { kind: 'unread' | 'checking' | 'stopping' | 'awaiting' | 'puttingBack' }
  | ({ kind: 'nothing' } & Offers)
  /** `sizeGb` 0: what goes frees less than 1 GB. */
  | ({ kind: 'ready'; sizeGb: number; hasMerged: boolean; hasFoundMore: boolean } & Offers)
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
      /** What failed can be tried again; what a stop left can go on. */
      left: { why: 'failed' | 'stopped'; sizeGb: number } | null;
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
  /** `gainedBytes` of a press whose sizes were known no more. */
  changed: { gainedBytes: number | null } | null;
  /** The repository on the page. */
  root: string;
  hasOrigin: boolean;
  /** The fetch that a person pressed. */
  fetch: 'none' | 'running' | 'failed';
}

function endedState(run: CleanUpRun, cleanup: CleanupState): HeaderState {
  const own = run.removal;
  if (own?.putBack === 'running') return { kind: 'puttingBack' };
  const open = [...run.rows.cache, ...run.rows.others].filter(({ id }) => ['failed', 'waiting'].includes(run.turns.get(id)?.status ?? 'waiting'));
  const sizeGb = open.reduce((sum, row) => sum + cacheStanding(row, run.turns.get(row.id)).leftGb, 0);
  const hasFailed = open.some(({ id }) => run.turns.get(id)?.status === 'failed');
  const hasRemoved = own?.rows.some(({ status }) => status !== 'kept' && status !== 'waiting') ?? false;
  const hasCleared = [...run.turns.values()].some(({ hasCleared, wentBytes }) => hasCleared || wentBytes > 0);
  return {
    kind: 'ended',
    gainedGb: hasRemoved || hasCleared ? gainedGb(run.gainedBytes ?? 0) : null,
    isGainUnread: (hasRemoved || hasCleared) && run.gainedBytes === null,
    removed: own?.rows.filter(({ status }) => status === 'removed').length ?? 0,
    failed: hasFailed ? 'cache' : own?.phase === 'failed' ? 'removal' : null,
    left: open.length === 0 ? null : { why: hasFailed ? 'failed' : 'stopped', sizeGb },
    canPutBack: own !== null && own === cleanup && canPutBack(own),
    putBack: own?.putBack === 'done' ? { count: putBackCount(own), total: putBackAsked(own) } : null,
  };
}

function runState(run: CleanUpRun, { cleanup, clearing }: HeaderFacts): HeaderState {
  const own = run.removal;
  const working = (act: 'removing' | 'clearing'): HeaderState => ({ kind: 'working', act, turn: turnOf(run.rows, run.turns, own), canStop: act === 'clearing', isByRule: false });
  if (run.phase === 'ended') return endedState(run, cleanup);
  if (run.phase === 'removing') return own?.phase === 'removing' || own?.phase === 'done' ? working('removing') : { kind: 'checking' };
  if (run.phase === 'clearingOthers') return run.isStopWanted ? { kind: 'stopping' } : working('clearing');
  if (clearing?.phase === 'awaiting-space') return { kind: 'awaiting' };
  if (run.phase === 'settling') return run.turns.size > 0 ? { kind: 'awaiting' } : working('removing');
  return run.isStopWanted || clearing?.phase === 'stopping' ? { kind: 'stopping' } : working('clearing');
}

export function headerStateOf(facts: HeaderFacts): HeaderState {
  const { isAnswered, isMeasuring, rows, run, isElsewhere, cleanup, clearing, isRuleOn, hasFoundMore, changed, root, hasOrigin, fetch } = facts;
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
  const offers = { canFetch: !hasMerged && hasOrigin, isFetching: fetch === 'running', hasFetchFailed: fetch === 'failed', changedAfterGb: changed && gainedGb(changed.gainedBytes ?? 0), canPutBack: canUndo };
  if (!hasMerged && rows.cache.length + rows.others.length === 0) return { kind: 'nothing', ...offers };
  return { kind: 'ready', sizeGb: sumGb(rows.merged) + sumGb(rows.cache) + sumGb(rows.others), hasMerged, hasFoundMore, ...offers };
}
