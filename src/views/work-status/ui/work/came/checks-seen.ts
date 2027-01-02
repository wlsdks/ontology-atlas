import type { CheckKind, CheckRun, ChecksSeen } from '@/shared/contract/task-asks';
import type { ChangedFile } from '@/shared/contract/work-changes';

import type { TaskChangesRead } from '../../../model/work/changes-reader';

/** In the order they are shown. */
const KINDS = ['test', 'browser-test', 'rust-test', 'typecheck', 'lint'] as const satisfies readonly CheckKind[];
const ORDER = { failed: 0, outdated: 1, 'ran-none': 2, 'not-known': 3, passed: 4 } as const;

/** `outdated`: files changed, went or moved after it began, and it did not run again. */
export type CheckStands = CheckRun['outcome']['kind'] | 'outdated';

export interface SeenCheck {
  kind: CheckKind;
  stands: CheckStands;
  run: CheckRun;
  /** The files that changed after it began, as far as the disk tells when. */
  changedAfter: string[];
  /** The agent removed or moved files of its own after it, which may have been a trial or a part of the work. */
  isBeforeRemoval: boolean;
}

export interface SeenChecks {
  rows: SeenCheck[];
  hasTests: boolean;
}

const isTest = (kind: CheckKind) => kind !== 'typecheck' && kind !== 'lint';
const atMs = (moment: string | null) => (moment === null ? -Infinity : Date.parse(moment));

/** A failure first: one run is kept of each command, so this one did not run again. Then the newest that ran a check: a mistyped later command does not undo a pass, and one whose end nobody knows does. */
const tellingRun = (runs: readonly CheckRun[]): CheckRun => runs.find(({ outcome }) => outcome.kind === 'failed') ?? runs.find(({ outcome }) => outcome.kind !== 'ran-none') ?? runs[0]!;

/** From when on an edit came too late for it: what the command itself wrote before the check was there for it. */
const testedMs = ({ editsFirst, beganAt, endedAt }: CheckRun) => atMs(editsFirst ? endedAt : beganAt);

/** How each kind of check stands after the last edit, the worst first. O(files + runs). */
export function seenChecksOf({ runs, tookAwayAt, editedAt }: Pick<ChecksSeen, 'runs' | 'tookAwayAt' | 'editedAt'>, files: readonly Pick<ChangedFile, 'path' | 'changedAt' | 'how'>[]): SeenChecks {
  // Agents put their own trial files away after the tests: only a file that the repository misses now was taken from it.
  const isMissed = files.some(({ how }) => how.kind === 'deleted' || how.kind === 'renamed');
  const editedMs = files.reduce((newest, { changedAt }) => Math.max(newest, atMs(changedAt)), Math.max(atMs(editedAt), isMissed ? atMs(tookAwayAt) : -Infinity));
  const isBeforeRemoval = (run: CheckRun) => atMs(tookAwayAt) > atMs(run.endedAt);
  const rows = KINDS.flatMap((kind): SeenCheck[] => {
    const ofKind = runs.filter((run) => run.kind === kind);
    if (ofKind.length === 0) return [];
    const since = ofKind.filter((run) => testedMs(run) >= editedMs);
    if (since.length > 0) {
      const run = tellingRun(since);
      return [{ kind, stands: run.outcome.kind, run, changedAfter: [], isBeforeRemoval: isBeforeRemoval(run) }];
    }
    const run = ofKind[0]!;
    return [{ kind, stands: 'outdated', run, changedAfter: files.filter(({ changedAt }) => atMs(changedAt) > testedMs(run)).map(({ path }) => path), isBeforeRemoval: isBeforeRemoval(run) }];
  });
  return { rows: rows.toSorted((one, other) => ORDER[one.stands] - ORDER[other.stands]), hasTests: rows.some(({ kind }) => isTest(kind)) };
}

/** The checks beside what the task changed; `null` where there is nothing to hold them against, or nobody knows it. */
export function checksBeside(checks: ChecksSeen | null, changes: TaskChangesRead | null): (SeenChecks & { files: readonly ChangedFile[] }) | null {
  if (checks === null || changes?.kind !== 'read' || changes.files.length === 0) return null;
  return { ...seenChecksOf(checks, changes.files), files: changes.files };
}

/** A task that changed only text needs no test, so that none ran is no news. */
export const needsChecks = (files: readonly Pick<ChangedFile, 'kind'>[]): boolean => files.some(({ kind }) => kind !== 'docs');

/** What the row says of the checks: those of one standing, the worst there is. */
export interface RowChecks {
  stands: 'failed' | 'outdated' | 'ran-none';
  rows: SeenCheck[];
}

/** `isNews`: the end was not read. That a check is outdated or found no test is told once, that one failed until it runs again or the work is in the main branch. */
export function rowChecksOf(checks: ChecksSeen | null, changes: TaskChangesRead | null, isNews: boolean): RowChecks | null {
  if (changes?.kind === 'read' && changes.landed === 'whole') return null;
  const rows = checksBeside(checks, changes)?.rows ?? [];
  for (const stands of isNews ? (['failed', 'outdated', 'ran-none'] as const) : (['failed'] as const)) {
    const those = rows.filter((row) => row.stands === stands);
    if (those.length > 0) return { stands, rows: those };
  }
  return null;
}

/** What the agent can be asked to do about its checks, and for which kinds. */
export type CheckAsk = { do: 'fix' | 'again'; rows: SeenCheck[] } | { do: 'test' };

/** The one thing to ask next: a failure before what has to run again, and that before a test nobody ran. */
export function checkAskOf({ rows, hasTests, files }: SeenChecks & { files: readonly Pick<ChangedFile, 'kind'>[] }): CheckAsk | null {
  const failed = rows.filter(({ stands }) => stands === 'failed');
  if (failed.length > 0) return { do: 'fix', rows: failed };
  const unsettled = rows.filter(({ stands }) => stands !== 'passed');
  // The same command would find no test again.
  if (unsettled.length > 0 && unsettled.every(({ kind, stands }) => stands === 'ran-none' && isTest(kind))) return { do: 'test' };
  if (unsettled.length > 0) return { do: 'again', rows: unsettled };
  return !hasTests && needsChecks(files) ? { do: 'test' } : null;
}
