import type { LastCell, PushTimesRow, PushTimesTable } from '../../model/checks-path/push-times';

/** A lane of the last push, or the whole of it, as a bar on the chart's one axis. */
export interface ChartRow {
  /** `null` for the whole push. */
  lane: string | null;
  last: LastCell;
  /** The last push's own time; null where it did not run. */
  seconds: number | null;
  /** Lowest and highest recent pass; one pass alone is both. */
  passes: { low: number; high: number } | null;
}

export interface PushChart {
  rows: ChartRow[];
  /** Lanes the last push skipped that no pass is on record for: they have nothing to draw. */
  neverPassed: string[];
  goal: number | null;
  /** How far past the goal the last push went; null within it, without one, or for a push that failed. */
  overGoalBy: number | null;
  /** Where the axis ends, in seconds: the goal, or the longest time drawn where that is longer. */
  end: number;
}

function chartRow({ lane, last, dotSeconds, range, onePass }: PushTimesRow): ChartRow {
  return { lane, last, seconds: dotSeconds, passes: range ?? (onePass && !onePass.last ? { low: onePass.seconds, high: onePass.seconds } : null) };
}

/**
 * What the last push drew: the whole of it, the lanes it ran from the longest, then those it skipped
 * in the table's order, which is their slowest pass first. O(lanes log lanes).
 */
export function pushChart({ lastPush, rows }: PushTimesTable): PushChart {
  const drawn = rows.map(chartRow);
  const hasTime = (row: ChartRow) => row.seconds !== null;
  const ran = drawn.filter((row) => row.lane !== null && hasTime(row)).sort((left, right) => right.seconds! - left.seconds!);
  const skipped = drawn.filter((row) => row.lane !== null && !hasTime(row));
  const goal = lastPush.budgetSeconds;
  const kept = [...drawn.filter((row) => row.lane === null), ...ran, ...skipped.filter((row) => row.passes !== null)];
  return {
    rows: kept,
    neverPassed: skipped.filter((row) => row.passes === null).map((row) => row.lane!),
    goal,
    overGoalBy: lastPush.outcome === 'pass' && goal !== null && lastPush.seconds > goal ? lastPush.seconds - goal : null,
    end: Math.max(goal ?? 0, ...kept.flatMap((row) => [row.seconds ?? 0, row.passes?.high ?? 0])),
  };
}
