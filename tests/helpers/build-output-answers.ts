import type { AmountKept, BuildOutputFigure, BuildOutputRead, BuildOutputRuleTold, ClearEnding } from '@/shared/contract/work-status';

type Offered = Extract<BuildOutputRead, { kind: 'offered' }>;

const GB = 1_000_000_000;
const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const figure = (incrementalGb: number, wholeProfileGb: number, hasOutput = true): BuildOutputFigure => ({
  incrementalBytes: incrementalGb * GB, wholeProfileBytes: wholeProfileGb * GB, hasOutput, worktrees: null, readAt: minutesAgo(0), readingId: 'reading',
});
const rule = (keepsFree: AmountKept | null, patch: Partial<BuildOutputRuleTold> = {}): BuildOutputRuleTold => ({
  keepsFree, choices: ['gb100', 'gb200', 'gb300'], checkedAt: keepsFree && minutesAgo(0), isRunningOut: false, hasFailed: false, ...patch,
});
const offered = (patch: Partial<Offered>): Offered => ({
  kind: 'offered', diskBytes: 994.6 * GB, freeBytes: 318.2 * GB, isLow: false, figure: null, isMeasuring: false, counted: [], clearing: null, lastClear: null, rule: rule(null), ...patch,
});
const ended = (ending: ClearEnding, patch: Partial<Offered>) => offered({ lastClear: { endedAt: minutesAgo(1), ending, isByRule: Boolean(patch.rule?.keepsFree) }, ...patch });

/** What `build_output_read` answers in each state of `docs/specs/2026-12-25-build-output.md`. */
export const buildOutputAnswers = () => ({
  measuring: offered({ isMeasuring: true }),
  somethingToClear: offered({ figure: figure(81.4, 153.7) }),
  measuringAgain: offered({ figure: { ...figure(81.4, 153.7), readAt: minutesAgo(12) }, isMeasuring: true }),
  clearing: offered({ figure: figure(81.4, 153.7), clearing: { phase: 'clearing', step: 'incremental', clearId: 'clear' } }),
  clearingAll: offered({ figure: figure(0, 46.2), clearing: { phase: 'clearing', step: 'whole-profile', clearId: 'clear' } }),
  stopping: offered({ figure: figure(81.4, 153.7), clearing: { phase: 'stopping', step: 'incremental', clearId: 'clear' } }),
  awaitingSpace: offered({ clearing: { phase: 'awaiting-space', step: 'incremental', clearId: 'clear' } }),
  endedAndMeasuring: ended({ kind: 'cleared', gainedBytes: 78.9 * GB }, { freeBytes: 397.1 * GB, isMeasuring: true }),
  endedWithMore: ended({ kind: 'cleared', gainedBytes: 78.9 * GB }, { freeBytes: 397.1 * GB, figure: figure(0, 46.2) }),
  endedWithNothingMore: ended({ kind: 'cleared', gainedBytes: 44.8 * GB }, { freeBytes: 441.9 * GB, figure: figure(0, 0) }),
  freeSpaceDidNotGrow: ended({ kind: 'free-space-did-not-grow' }, { figure: figure(0, 46.2) }),
  failed: ended({ kind: 'failed' }, { figure: figure(81.4, 153.7) }),
  nothingToClear: offered({ figure: figure(0, 0) }),
  noOutput: offered({ figure: figure(0, 0, false) }),
  ruleChecked: offered({ figure: figure(81.4, 153.7), rule: rule('gb200') }),
  ruleCleared: ended({ kind: 'cleared', gainedBytes: 44.8 * GB }, { freeBytes: 201.4 * GB, figure: figure(0, 46.2), rule: rule('gb200') }),
  ruleClearing: offered({ freeBytes: 196.3 * GB, clearing: { phase: 'clearing', step: 'incremental', clearId: 'clear' }, rule: rule('gb200') }),
  ruleMissed: offered({ figure: figure(81.4, 153.7), rule: rule('gb200', { checkedAt: minutesAgo(25) }) }),
  ruleRunsOut: offered({ freeBytes: 61.2 * GB, isLow: true, figure: figure(0, 0), rule: rule('gb200', { isRunningOut: true }) }),
  ruleFailed: offered({ freeBytes: 61.2 * GB, isLow: true, rule: rule('gb200', { hasFailed: true, isRunningOut: true }) }),
  ruleGainedNothing: ended({ kind: 'free-space-did-not-grow' }, { freeBytes: 140.8 * GB, rule: rule('gb200', { hasFailed: true }) }),
  onAnotherSystem: { kind: 'not-offered', why: 'system' },
}) satisfies Record<string, BuildOutputRead>;
