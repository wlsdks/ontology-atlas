import type { BuildOutputClearing } from '@/shared/contract/work-status';
import { canPutBack, gainedGb, isCleanupBusy, putBackAsked, putBackCount, type CleanupState } from '@/widgets/work-monitor';

import { sumGb, type CleanUpRows } from './clean-up-rows';
import type { CleanUpRun } from './clean-up-run';
import { cacheStanding, turnOf } from './clean-up-turns';

/** What stands at the right end of the page's first line. */
export type HeaderState =
  | { kind: 'unread' | 'measuring' | 'checking' | 'stopping' | 'awaiting' | 'nothing' | 'puttingBack' }
  /** `sizeGb` 0: what goes frees less than 1 GB. */
  | { kind: 'ready'; sizeGb: number; hasMerged: boolean; hasFoundMore: boolean }
  /** `turn` is `null` for a clear that was not pressed on this page. */
  | { kind: 'working'; act: 'removing' | 'clearing'; turn: { at: number; of: number } | null; canStop: boolean }
  | {
      kind: 'ended';
      /** `null`: nothing was deleted, and `failed` says what would not go. */
      gainedGb: number | null;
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
  clearing: BuildOutputClearing | null;
  isRuleOn: boolean;
  hasFoundMore: boolean;
}

function endedState(run: CleanUpRun, cleanup: CleanupState): HeaderState {
  const own = run.hasRemoval ? cleanup : null;
  if (own?.putBack === 'running') return { kind: 'puttingBack' };
  const open = run.rows.cache.filter(({ id }) => ['failed', 'waiting'].includes(run.turns.get(id)?.status ?? 'waiting'));
  const sizeGb = open.reduce((sum, row) => sum + cacheStanding(row, run.turns.get(row.id)).leftGb, 0);
  const hasFailed = open.some(({ id }) => run.turns.get(id)?.status === 'failed');
  const hasRemoved = own?.rows.some(({ status }) => status !== 'kept' && status !== 'waiting') ?? false;
  const hasCleared = [...run.turns.values()].some(({ hasCleared, wentBytes }) => hasCleared || wentBytes > 0);
  return {
    kind: 'ended',
    gainedGb: hasRemoved || hasCleared ? gainedGb(run.gainedBytes ?? 0) : null,
    failed: hasFailed ? 'cache' : own?.phase === 'failed' ? 'removal' : null,
    left: open.length === 0 ? null : { why: hasFailed ? 'failed' : 'stopped', sizeGb },
    canPutBack: own !== null && canPutBack(own),
    putBack: own?.putBack === 'done' ? { count: putBackCount(own), total: putBackAsked(own) } : null,
  };
}

function runState(run: CleanUpRun, { cleanup, clearing }: HeaderFacts): HeaderState {
  const own = run.hasRemoval ? cleanup : null;
  if (run.phase === 'ended') return endedState(run, cleanup);
  if (clearing?.phase === 'awaiting-space') return { kind: 'awaiting' };
  if (run.phase === 'settling') return run.rows.cache.length > 0 ? { kind: 'awaiting' } : { kind: 'working', act: 'removing', turn: turnOf(run.rows, run.turns, own), canStop: false };
  if (run.phase === 'removing') return own?.phase === 'removing' || own?.phase === 'done' ? { kind: 'working', act: 'removing', turn: turnOf(run.rows, run.turns, own), canStop: false } : { kind: 'checking' };
  if (clearing?.phase === 'stopping') return { kind: 'stopping' };
  return { kind: 'working', act: 'clearing', turn: turnOf(run.rows, run.turns, own), canStop: true };
}

export function headerStateOf(facts: HeaderFacts): HeaderState {
  const { isAnswered, isMeasuring, rows, run, isElsewhere, cleanup, clearing, isRuleOn, hasFoundMore } = facts;
  if (run) return runState(run, facts);
  if (isCleanupBusy(cleanup)) return cleanup.putBack === 'running' ? { kind: 'puttingBack' } : { kind: 'working', act: 'removing', turn: null, canStop: false };
  if (clearing?.phase === 'awaiting-space') return { kind: 'awaiting' };
  if (clearing?.phase === 'stopping') return { kind: 'stopping' };
  if (clearing) return { kind: 'working', act: 'clearing', turn: null, canStop: !isRuleOn };
  if (isElsewhere) return { kind: 'working', act: 'clearing', turn: null, canStop: false };
  if (!isAnswered) return { kind: 'unread' };
  if (isMeasuring) return { kind: 'measuring' };
  const hasMerged = rows.merged.length + rows.branches.length > 0;
  if (!hasMerged && rows.cache.length === 0) return { kind: 'nothing' };
  return { kind: 'ready', sizeGb: sumGb(rows.merged) + sumGb(rows.cache), hasMerged, hasFoundMore };
}
