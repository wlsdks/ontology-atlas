import { useEffect, useState } from 'react';

import { BEAT, landedBy, type PreviewRun } from './preview-clock';

/**
 * The time of the latest mark a run has passed, in ms from its start: it changes only at `marks`, so
 * a count that ticks as things land re-renders once per landing and never per frame. A still run is
 * past every mark; once the last mark passes nothing is scheduled.
 */
export function useRunClock(run: PreviewRun, marks: readonly number[]): number {
  const key = marks.join(',');
  const runKey = `${run.kind}:${run.id}:${key}`;
  const [latest, setLatest] = useState<{ runKey: string; passed: number } | null>(null);
  useEffect(() => {
    if (run.kind === 'still') return;
    // `key` carries `marks` by value: a specimen rebuilds the array on every render.
    const times = key ? [...new Set(key.split(',').map(Number))] : [];
    const timers = times.map(at => window.setTimeout(() => setLatest({ runKey, passed: at }), Math.max(0, at)));
    return () => timers.forEach(timer => window.clearTimeout(timer));
  }, [run.kind, runKey, key]);
  if (run.kind === 'still') return Infinity;
  return latest?.runKey === runKey ? latest.passed : -Infinity;
}

/**
 * A count that ticks as `landings` pass. On a replay it holds the rested total while the assemble
 * beat clears (one `--motion-fast`), then counts again from none.
 */
export function tickedCount(run: PreviewRun, passed: number, landings: readonly number[]): number {
  if (run.kind === 'replay' && passed < BEAT.fast) return landings.length;
  return landedBy(landings, passed);
}
