import type { ScopePushTimes } from '@/shared/lib/harness-scopes/tauri-harness-scopes';
import { compareText } from '@/shared/lib/locale-text/text-order';

import type { ChecksPath } from './checks-path-types';
import { initialStageId } from './path-definition';

/**
 * Push times from `atlas-push-times.tsv`, format 1 (`docs/features/harness.md`, "Push times"):
 * parsed by the spec's reader rules, then derived into the rows Checks › Push draws. Every figure
 * here is one a line holds, or the lowest or highest of such figures: no median, no sum of lanes,
 * and a skip never counts as a pass.
 */

/** Pushes whose lanes become rows. */
export const ROW_PUSHES = 20;
/** Passing runs a range is taken from, and the fewest that make one. */
export const RANGE_RUNS = 20;
export const RANGE_FROM = 2;
/** Pushes Recent pushes lists. */
export const RECENT_PUSHES = 10;
const NAME_MAX = 64;
/** Longer than any branch name a host keeps; a longer field is not one, and a page cannot show it. */
const BRANCH_MAX = 255;
const SECONDS_MAX = 86_400;
const BRANCHES_MAX = 5;

export type LaneOutcome = 'pass' | 'fail' | 'skip';
/** `proven`: an earlier run passed on this content. `missing`: its tool is not installed here. */
export type SkipCause = 'proven' | 'missing' | null;

export interface LaneRun {
  name: string;
  outcome: LaneOutcome;
  seconds: number;
  cause: SkipCause;
}

export interface PushRun {
  endedMs: number;
  outcome: 'pass' | 'fail';
  /** The whole hook's wait, as the push line says; never a sum of its lanes. */
  seconds: number;
  /** Remote branch names the push updated; empty for `-`. */
  branches: string[];
  budgetSeconds: number | null;
  /** Its lane lines, in file order. */
  lanes: LaneRun[];
}

export type LastCell =
  | { kind: 'time'; seconds: number }
  | { kind: 'failed'; seconds: number }
  | { kind: 'overBudget'; seconds: number }
  | { kind: 'skipped'; cause: SkipCause }
  | { kind: 'notRun' };

export interface PushTimesRow {
  /** `null` for Whole push. */
  lane: string | null;
  last: LastCell;
  /** Where the dot sits: the last run's time, when it ran. */
  dotSeconds: number | null;
  /** Lowest and highest of the last `RANGE_RUNS` passing runs; null under `RANGE_FROM`. */
  range: { low: number; high: number } | null;
  /**
   * The only passing run, when there is exactly one; `last` when it is the last push's own run,
   * whose time the Last cell already shows. Null with no pass, and with a range.
   */
  onePass: { seconds: number; last: boolean } | null;
}

export interface PushTimesTable {
  lastPush: PushRun;
  /** Whole push first, then lanes by their range's high end, slowest first. */
  rows: PushTimesRow[];
  /** One scale for every row's mark. */
  scaleValues: number[];
  /** The last `RECENT_PUSHES` pushes, newest first. */
  recent: PushRun[];
}

export type PushTimesState =
  | { state: 'absent' }
  | { state: 'none' }
  /** Bound to a folder with no `.git` of its own: the record lives above it, and is not read. */
  | { state: 'noGitFolder' }
  | { state: 'unreadable'; path: string | null }
  | { state: 'read'; path: string | null; table: PushTimesTable };

const SECONDS = /^\d{1,5}(?:\.\d{1,3})?$/;
const UNIX_SECONDS = /^\d{1,12}$/;

function secondsOf(field: string | undefined): number | null {
  if (field === undefined || !SECONDS.test(field)) return null;
  const value = Number(field);
  return value <= SECONDS_MAX ? value : null;
}

function laneOf(fields: readonly string[]): LaneRun | null {
  const [, name = '', outcome, secondsField, causeField] = fields;
  const seconds = secondsOf(secondsField);
  if ([...name].length < 1 || [...name].length > NAME_MAX || seconds === null) return null;
  if (outcome !== 'pass' && outcome !== 'fail' && outcome !== 'skip') return null;
  const cause = outcome === 'skip' && (causeField === 'proven' || causeField === 'missing') ? causeField : null;
  return { name, outcome, seconds: outcome === 'skip' ? 0 : seconds, cause };
}

function pushOf(fields: readonly string[], lanes: LaneRun[]): PushRun | null {
  const [, ended = '', outcome, secondsField, branchesField, budgetField] = fields;
  const seconds = secondsOf(secondsField);
  if (!UNIX_SECONDS.test(ended) || seconds === null || branchesField === undefined) return null;
  if (outcome !== 'pass' && outcome !== 'fail') return null;
  const branches = branchesField === '-' ? [] : branchesField.split(' ').filter((branch) => branch.length > 0);
  if (branchesField !== '-' && (branches.length === 0 || branches.length > BRANCHES_MAX)) return null;
  if (branches.some((branch) => [...branch].length > BRANCH_MAX)) return null;
  const budgetSeconds = budgetField === undefined ? null : secondsOf(budgetField);
  if (budgetField !== undefined && budgetSeconds === null) return null;
  return { endedMs: Number(ended) * 1000, outcome, seconds, branches, budgetSeconds, lanes };
}

/**
 * Format 1's pushes in file order. Skipped: blank and `#` lines, unknown kinds, malformed lines, a
 * last line with no newline (a torn end), lane lines with no push line after them, and the lane
 * lines of a malformed push line. Fields past the known ones are ignored. O(length).
 */
export function parsePushTimes(text: string): PushRun[] {
  const lines = text.split('\n');
  // The piece after the last newline is a line still being written, or nothing.
  lines.pop();
  const pushes: PushRun[] = [];
  let lanes: LaneRun[] = [];
  for (const line of lines) {
    if (line.length === 0 || line.startsWith('#')) continue;
    const fields = line.split('\t');
    if (fields[0] === 'lane') {
      const run = laneOf(fields);
      if (run) lanes.push(run);
    } else if (fields[0] === 'push') {
      // Every push line closes its lanes, kept or not: a rejected push's lanes are not the next one's.
      const run = pushOf(fields, lanes);
      if (run) pushes.push(run);
      lanes = [];
    }
  }
  return pushes;
}

/** Lowest and highest of the last `RANGE_RUNS` values, from `RANGE_FROM` of them. O(values). */
function rangeOf(values: readonly number[]): { low: number; high: number } | null {
  const last = values.slice(-RANGE_RUNS);
  if (last.length < RANGE_FROM) return null;
  return { low: Math.min(...last), high: Math.max(...last) };
}

function onePassOf(values: readonly number[], lastPassed: boolean): PushTimesRow['onePass'] {
  return values.length === 1 ? { seconds: values[0]!, last: lastPassed } : null;
}

function laneLast(run: LaneRun | undefined): LastCell {
  if (!run) return { kind: 'notRun' };
  if (run.outcome === 'skip') return { kind: 'skipped', cause: run.cause };
  return run.outcome === 'fail' ? { kind: 'failed', seconds: run.seconds } : { kind: 'time', seconds: run.seconds };
}

function wholeLast(push: PushRun): LastCell {
  if (push.outcome === 'fail') return { kind: 'failed', seconds: push.seconds };
  if (push.budgetSeconds !== null && push.seconds > push.budgetSeconds) return { kind: 'overBudget', seconds: push.seconds };
  return { kind: 'time', seconds: push.seconds };
}

const lastSeconds = (cell: LastCell): number | null => ('seconds' in cell ? cell.seconds : null);

/** Lanes with a range by its high end, slowest first; then by last time, then by name. */
function compareLanes(left: PushTimesRow, right: PushTimesRow): number {
  if (left.range && right.range) return right.range.high - left.range.high || compareNames(left, right);
  if (left.range || right.range) return left.range ? -1 : 1;
  const leftTime = lastSeconds(left.last) ?? -1;
  const rightTime = lastSeconds(right.last) ?? -1;
  return rightTime - leftTime || compareNames(left, right);
}

function compareNames(left: PushTimesRow, right: PushTimesRow): number {
  return compareText(left.lane ?? '', right.lane ?? '');
}

/** The table for `pushes`, which holds at least one push. O(lines). */
export function pushTimesTable(pushes: readonly PushRun[]): PushTimesTable {
  const lastPush = pushes[pushes.length - 1]!;
  const passingRuns = new Map<string, number[]>();
  for (const push of pushes) {
    for (const lane of push.lanes) {
      if (lane.outcome !== 'pass') continue;
      const runs = passingRuns.get(lane.name) ?? [];
      runs.push(lane.seconds);
      passingRuns.set(lane.name, runs);
    }
  }
  const named = new Set(pushes.slice(-ROW_PUSHES).flatMap((push) => push.lanes.map((lane) => lane.name)));
  const lanes = [...named].map((name): PushTimesRow => {
    const run = lastPush.lanes.findLast((lane) => lane.name === name);
    const last = laneLast(run);
    const passes = passingRuns.get(name) ?? [];
    return { lane: name, last, dotSeconds: lastSeconds(last), range: rangeOf(passes), onePass: onePassOf(passes, run?.outcome === 'pass') };
  });
  const wholePasses = pushes.filter((push) => push.outcome === 'pass').map((push) => push.seconds);
  const whole: PushTimesRow = {
    lane: null,
    last: wholeLast(lastPush),
    dotSeconds: lastPush.seconds,
    range: rangeOf(wholePasses),
    onePass: onePassOf(wholePasses, lastPush.outcome === 'pass'),
  };
  const rows = [whole, ...lanes.sort(compareLanes)];
  return {
    lastPush,
    rows,
    scaleValues: rows.flatMap((row) => [row.dotSeconds, row.range?.high ?? null]).filter((value): value is number => value !== null),
    recent: pushes.slice(-RECENT_PUSHES).reverse(),
  };
}

/** What Checks › Push draws from the read. A record with no valid push line is unreadable. */
export function pushTimesState(read: ScopePushTimes | null | undefined): PushTimesState {
  if (!read) return { state: 'absent' };
  if (read.status === 'no-git-folder') return { state: 'noGitFolder' };
  if (read.status === 'missing') return { state: 'none' };
  if (read.status !== 'read' || read.text === null) return { state: 'unreadable', path: read.path };
  const pushes = parsePushTimes(read.text);
  if (pushes.length === 0) return { state: 'unreadable', path: read.path };
  return { state: 'read', path: read.path, table: pushTimesTable(pushes) };
}

/** The lanes a push skipped, in file order. */
export function skippedLanes(push: PushRun): LaneRun[] {
  return push.lanes.filter((lane) => lane.outcome === 'skip');
}

/**
 * The path with Push drawn as a stage that has something once a record exists, so a hook Atlas
 * does not read (`.husky/pre-push`) still leaves Push solid and first. O(stages).
 */
export function withPushRecord(path: ChecksPath, recorded: boolean): ChecksPath {
  if (!recorded) return path;
  const stages = path.stages.map((stage) => (stage.id === 'push' && stage.empty ? { ...stage, empty: false } : stage));
  return { ...path, stages, initialStage: initialStageId(stages) };
}
