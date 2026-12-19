import { useEffect, useState } from 'react';

import { landedBy, type PreviewRun } from './preview-clock';
import { afterDelay } from '@/shared/lib/scheduling/sleep';

/**
 * The time of the latest mark a run has passed, in ms from its start: it changes only at `marks`, so
 * a count that ticks as things land re-renders once per landing and never per frame. A still run is
 * past every mark; once the last mark passes nothing is scheduled.
 */
export function useRunClock(run: PreviewRun, marks: readonly number[]): number {
  const key = marks.join(',');
  const runKey = `${run.kind}:${key}`;
  const [latest, setLatest] = useState<{ runKey: string; passed: number } | null>(null);
  useEffect(() => {
    if (run.kind === 'still') return;
    // `key` carries `marks` by value: a specimen rebuilds the array on every render.
    const times = key ? [...new Set(key.split(',').map(Number))] : [];
    const timers = times.map(at => afterDelay(() => setLatest({ runKey, passed: at }), Math.max(0, at)));
    return () => timers.forEach(cancel => cancel());
  }, [run.kind, runKey, key]);
  if (run.kind === 'still') return Infinity;
  return latest?.runKey === runKey ? latest.passed : -Infinity;
}

/** A count that ticks as `landings` pass: how many have landed by `passed`. */
export function tickedCount(passed: number, landings: readonly number[]): number {
  return landedBy(landings, passed);
}
