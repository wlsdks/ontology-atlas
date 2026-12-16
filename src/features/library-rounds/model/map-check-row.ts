import { MAP_CHECK_RESULT_PATH, type MapCheckCounts, type MapCheckRun, type MapCheckSchedule } from '@/entities/library-round';

import type { SchedulesRunnerValue } from './rounds-runner-value';

export interface MapCheckNotes {
  /** Concepts Git could not date, so they were not compared; 0 when every one was. */
  notDated: number;
  noCode: boolean;
  tooMany: boolean;
  /** The branch the check before ran on, when it was another one. */
  otherBranch: string | null;
}

export interface MapCheckFigures {
  compared: number;
  /** Distinct concepts with a new finding. */
  newConcepts: number;
  newFindings: number;
  /** Distinct concepts with any finding, before what a person raised is added; `null` when `tooMany`. */
  foundConcepts: number | null;
  totalFindings: number;
  /** False when the check before could not be compared with, so "nothing new" is not known. */
  newKnown: boolean;
}

/** What one check's run says, for its schedule's row and its line in Run history. */
export type MapCheckOutcomeFacts =
  | ({ kind: 'somethingNew' | 'nothingNew' | 'nothingFound' } & MapCheckFigures & { notes: MapCheckNotes })
  /** Inside Git, with concepts, and not one of them could be dated: `nothingFound` would be false. */
  | { kind: 'nothingCompared'; notes: MapCheckNotes }
  | { kind: 'noGit' | 'stopped' | 'overTime' | 'failedFolder' }
  | { kind: 'failedRecord'; file: string }
  | { kind: 'failedGit'; detail: string };

export function selectMapCheckOutcome(run: MapCheckRun): MapCheckOutcomeFacts {
  if (run.counts) return outcomeOfCounts(run.counts, run.otherBranch);
  if (run.end === 'failedGit') return { kind: 'failedGit', detail: run.detail ?? '' };
  if (run.end === 'failedRecord' || run.end === 'checked') return { kind: 'failedRecord', file: MAP_CHECK_RESULT_PATH };
  return { kind: run.end };
}

function outcomeOfCounts({ concepts, notDated, hasCode, tooMany, ...counts }: MapCheckCounts, otherBranch: string | null): MapCheckOutcomeFacts {
  const notes: MapCheckNotes = { notDated, noCode: !hasCode, tooMany, otherBranch };
  if (concepts > 0 && counts.compared === 0) return { kind: 'nothingCompared', notes };
  const kind = counts.totalFindings === 0 ? 'nothingFound' : counts.newFindings > 0 ? 'somethingNew' : 'nothingNew';
  return { kind, ...counts, notes };
}

export interface MapCheckRow {
  schedule: MapCheckSchedule;
  /** `waiting`: due, and held back by a busy computer. */
  now: 'paused' | 'offHere' | 'waiting' | 'working' | 'scheduled';
  /** When the run in progress started, while `now` is `working`. */
  startedAt: string | null;
  /** `null` until a first run ends. */
  last: { runId: string; endedAt: string; outcome: MapCheckOutcomeFacts } | null;
  /** Files that refused the last run's record, vault-relative. */
  unrecordedFiles: readonly string[];
}

/** One schedule's row, or `null` when the folder holds no map check with that id. */
export function selectMapCheckRow(
  runner: Pick<SchedulesRunnerValue, 'mapCheck' | 'running' | 'notAllowedHere'>,
  scheduleId: string,
): MapCheckRow | null {
  const { schedules, runs, waiting, unrecorded } = runner.mapCheck;
  const schedule = schedules.find((item) => item.id === scheduleId);
  if (!schedule) return null;
  const recorded = runs.filter((run) => run.roundId === scheduleId).reduce<MapCheckRun | null>(newerRun, null);
  const held = unrecorded.get(scheduleId) ?? null;
  const last = held ? newerRun(recorded, held.run) : recorded;
  const working = runner.running?.roundId === scheduleId ? runner.running : null;
  return {
    schedule,
    now: working ? 'working' : whileIdle(schedule, runner.notAllowedHere.has(scheduleId), waiting.has(scheduleId)),
    startedAt: working?.startedAt ?? null,
    last: last ? { runId: last.id, endedAt: last.endedAt, outcome: selectMapCheckOutcome(last) } : null,
    unrecordedFiles: held && held.run === last ? held.files : [],
  };
}

function newerRun(a: MapCheckRun | null, b: MapCheckRun): MapCheckRun {
  return a && Date.parse(a.endedAt) > Date.parse(b.endedAt) ? a : b;
}

function whileIdle(schedule: MapCheckSchedule, notAllowedHere: boolean, waits: boolean): MapCheckRow['now'] {
  if (!schedule.enabled) return 'paused';
  if (notAllowedHere) return 'offHere';
  return waits ? 'waiting' : 'scheduled';
}
