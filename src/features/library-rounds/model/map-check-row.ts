import { MAP_CHECK_RESULT_PATH, type MapCheckCounts, type MapCheckRun, type MapCheckSchedule, WRITTEN_BY_NEWER_ATLAS } from '@/entities/library-round';

import type { SchedulesRunnerValue } from './rounds-runner-value';

export interface MapCheckNotes {
  /** Concepts that could not be compared; 0 when every one was. */
  notDated: number;
  /** Some folders were not read, so their concepts were not compared. */
  partlyListed: boolean;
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
  /** Those of `foundConcepts` that Review's count leaves out; 0 when it is not known. */
  notInReviewCount: number;
  totalFindings: number;
  /** False when which findings are new cannot be told, so "nothing new" is not known. */
  newKnown: boolean;
}

/** What one check's run says, for its schedule's row and its line in Run history. */
export type MapCheckOutcomeFacts =
  | ({ kind: 'firstFound' | 'somethingNew' | 'nothingNew' | 'nothingFound' } & MapCheckFigures & { notes: MapCheckNotes })
  | { kind: 'nothingCompared' | 'noGit' | 'stopped' | 'overTime' | 'failedFolder' }
  | { kind: 'failedRecord' | 'failedRecordNewer'; file: string }
  | { kind: 'failedGit'; detail: string };

export function selectMapCheckOutcome(run: MapCheckRun): MapCheckOutcomeFacts {
  if (run.counts) return outcomeOfCounts(run.counts, run.otherBranch);
  if (run.end === 'failedGit') return { kind: 'failedGit', detail: run.detail ?? '' };
  if (run.end === 'failedRecord' || run.end === 'checked') {
    return { kind: run.detail === WRITTEN_BY_NEWER_ATLAS ? 'failedRecordNewer' : 'failedRecord', file: MAP_CHECK_RESULT_PATH };
  }
  return { kind: run.end };
}

function outcomeOfCounts(counts: MapCheckCounts, otherBranch: string | null): MapCheckOutcomeFacts {
  const { compared, newConcepts, newFindings, foundConcepts, changedConcepts, totalFindings, newKnown, notDated, partlyListed, hasCode, tooMany, isFirst } = counts;
  return {
    kind: totalFindings === 0 ? 'nothingFound' : isFirst ? 'firstFound' : newFindings > 0 ? 'somethingNew' : 'nothingNew',
    compared, newConcepts, newFindings, foundConcepts, totalFindings, newKnown,
    notInReviewCount: foundConcepts === null || changedConcepts === null ? 0 : foundConcepts - changedConcepts,
    notes: { notDated, partlyListed, noCode: !hasCode, tooMany, otherBranch },
  };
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
