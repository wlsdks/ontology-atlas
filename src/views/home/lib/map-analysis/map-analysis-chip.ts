import type { MapAnalysis, MapAnalysisRecordState } from '@/shared/lib/vault-folder/native-vault/tauri-map-analysis-record';
import { calendarDaysBetween } from '@/shared/lib/locale-text/calendar-days';
import { mappingShare, type MappingShareFigures } from '@/shared/lib/vault-document/mapping-share';

/**
 * What the map's analysis chip and its panel say, from the project note's line, the analysis
 * record and whether a press is mapping now (`docs/specs/2026-11-24-map-analysis-record.md`,
 * States). Pure: the hook supplies the clock.
 */

/** Panel rows: the newest analyses, newest first. */
export const MAP_ANALYSIS_ROWS_SHOWN = 5;

/**
 * A line written this recently reads as an analysis still running, as long as the mapping run's
 * own silence limit (`MAPPING_SILENCE_LIMIT_MS` in `features/work-run`): a terminal agent has no
 * press to watch.
 */
export const MAP_ANALYSIS_RUNNING_WINDOW_MS = 10 * 60_000;

export type MapAnalysisWhen = { kind: 'today' } | { kind: 'yesterday' } | { kind: 'days'; days: number };

export type MapAnalysisPill =
  | { kind: 'full'; percent: number; number: number; when: MapAnalysisWhen }
  | { kind: 'shareOnly'; percent: number }
  | { kind: 'noShare'; number: number; when: MapAnalysisWhen }
  | { kind: 'running'; percent: number }
  | { kind: 'runningNoShare'; number: number }
  /** A turn on this folder is running and has written nothing counted yet: the first map's start. */
  | { kind: 'starting' };

export interface MapAnalysisRow {
  id: string;
  number: number;
  at: string;
  agent: string | null;
  /** The share the analysis before it left; null for the first one with a count. */
  before: number | null;
  /** The share this analysis left; null when no code was connected. */
  after: number | null;
  added: number;
  changed: number;
}

export interface MapAnalysisChipModel {
  pill: MapAnalysisPill;
  share: { mapped: number; total: number; percent: number } | null;
  /** The latest analysis that counted the share. */
  counted: { number: number; when: MapAnalysisWhen } | null;
  rows: MapAnalysisRow[];
  earlier: number;
  record: MapAnalysisRecordState['kind'];
  /** Abilities the project note lists off the map, which the mapping run reads; mapping the rest is offered only above zero. */
  offMap: number;
  /** When the pill stops reading as running unless another line arrives; null when it does not run on the record's time. */
  runningUntilMs: number | null;
}

export interface MapAnalysisChipInput {
  /** The open folder holds a project concept (never the sample map). */
  hasProject: boolean;
  /** The widest `Not mapped yet` line of the folder's project notes. */
  noteFigures: MappingShareFigures | null;
  record: MapAnalysisRecordState;
  /** A press of Map the rest of the code is sending requests for this folder. */
  pressRunning: boolean;
  /** An in-app agent turn on this folder is running (its heartbeat is fresh and not complete). */
  turnRunning: boolean;
  /** When the folder's last in-app turn finished; a record line it outlives is no longer running. */
  turnCompletedAtMs: number | null;
  /** The folder holds no concept yet, so a running turn can only be drawing a first map. */
  mapEmpty: boolean;
  nowMs: number;
}

/** Calendar days in local time from `atMs` to `nowMs`; a time in the future reads as today. */
export function analysisWhen(atMs: number, nowMs: number): MapAnalysisWhen {
  const days = calendarDaysBetween(atMs, nowMs);
  if (!Number.isFinite(days) || days <= 0) return { kind: 'today' };
  if (days === 1) return { kind: 'yesterday' };
  return { kind: 'days', days };
}

function figuresOf(analysis: MapAnalysis): MappingShareFigures | null {
  return analysis.abilities ? { abilitiesTotal: analysis.abilities.total, abilitiesUncovered: analysis.abilities.offMap } : null;
}

/** Newest first, each with the share the analysis before it left. O(analyses). */
function rowsOf(analyses: readonly MapAnalysis[]): MapAnalysisRow[] {
  const rows: MapAnalysisRow[] = [];
  let before: number | null = null;
  for (const analysis of analyses) {
    const after = mappingShare(figuresOf(analysis))?.percent ?? null;
    rows.push({
      id: analysis.id,
      number: analysis.number,
      at: analysis.at,
      agent: analysis.agent,
      before: after === null ? null : before,
      after,
      added: analysis.concepts.added,
      changed: analysis.concepts.changed,
    });
    if (after !== null) before = after;
  }
  return rows.reverse();
}

function startingModel(record: MapAnalysisRecordState['kind']): MapAnalysisChipModel {
  return { pill: { kind: 'starting' }, share: null, counted: null, rows: [], earlier: 0, record, offMap: 0, runningUntilMs: null };
}

/**
 * Null when the chip is not drawn: neither a share nor a readable record to speak of, and no turn
 * running on an empty map that could start one.
 */
export function mapAnalysisChipModel(input: MapAnalysisChipInput): MapAnalysisChipModel | null {
  const starting = input.turnRunning && input.mapEmpty ? startingModel(input.record.kind) : null;
  if (!input.hasProject) return starting;
  const analyses = input.record.kind === 'read' ? input.record.analyses : [];
  const latest = analyses.at(-1) ?? null;
  const latestCounted = [...analyses].reverse().find((analysis) => analysis.abilities !== null) ?? null;
  // The note's line wins: it travels with the folder, and a hand edit or merge is newer than the record.
  const noteShare = mappingShare(input.noteFigures);
  const share = noteShare ?? (input.noteFigures === null && latestCounted ? mappingShare(figuresOf(latestCounted)) : null);
  if (share === null && latest === null) return starting;

  const latestAtMs = latest ? Date.parse(latest.at) : null;
  // A line dated after the clock is not "now": only a line from the last window counts.
  const sinceLatestMs = latestAtMs === null ? null : input.nowMs - latestAtMs;
  const finishedByTurn = latestAtMs !== null && input.turnCompletedAtMs !== null && input.turnCompletedAtMs >= latestAtMs;
  const runningUntilMs =
    latestAtMs !== null && sinceLatestMs !== null && sinceLatestMs >= 0 && sinceLatestMs < MAP_ANALYSIS_RUNNING_WINDOW_MS && !finishedByTurn
      ? latestAtMs + MAP_ANALYSIS_RUNNING_WINDOW_MS
      : null;
  const running = input.pressRunning || input.turnRunning || runningUntilMs !== null;
  // A first build rewrites the project's line as it goes; its share means something once it ends.
  const firstBuild = analyses.length === 0 || (analyses.length === 1 && runningUntilMs !== null);
  // A press of Map the rest of the code starts from a share already on the map, so it is never a
  // first build: the chip keeps that share, the figure the press's own progress row counts.
  if (input.turnRunning && !input.pressRunning && firstBuild) return { ...startingModel(input.record.kind), rows: rowsOf(analyses) };
  const when = latestAtMs !== null ? analysisWhen(latestAtMs, input.nowMs) : null;

  let pill: MapAnalysisPill;
  if (share !== null && running) pill = { kind: 'running', percent: share.percent };
  else if (running && latest) pill = { kind: 'runningNoShare', number: latest.number };
  else if (share !== null && latest && when) pill = { kind: 'full', percent: share.percent, number: latest.number, when };
  else if (share !== null) pill = { kind: 'shareOnly', percent: share.percent };
  else pill = { kind: 'noShare', number: latest!.number, when: when! };

  const rows = rowsOf(analyses);
  return {
    pill,
    share,
    counted: latestCounted ? { number: latestCounted.number, when: analysisWhen(Date.parse(latestCounted.at), input.nowMs) } : null,
    rows: rows.slice(0, MAP_ANALYSIS_ROWS_SHOWN),
    earlier: Math.max(0, rows.length - MAP_ANALYSIS_ROWS_SHOWN),
    record: input.record.kind,
    offMap: noteShare ? noteShare.total - noteShare.mapped : 0,
    runningUntilMs: input.pressRunning ? null : runningUntilMs,
  };
}
