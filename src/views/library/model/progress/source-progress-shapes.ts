/** A chart of fewer recorded days than this is a step, not a history. */
const CHART_MIN_DAYS = 3;

/** Buckets in which at least one page records its date: the days the chart can say something about. */
export function recordedDays(series: readonly { count: number }[]): number {
  let days = 0;
  let previous = 0;
  for (const point of series) {
    if (point.count > previous) days += 1;
    previous = point.count;
  }
  return days;
}

/** Whether the pages record enough days for the chart to tell a history. */
export function showsProgressChart(series: readonly { count: number }[]): boolean {
  return recordedDays(series) >= CHART_MIN_DAYS;
}
