import { skippedLanes, type LastCell, type PushRun } from '../../model/checks-path/push-times';
import { visibleLine } from '@/shared/lib/agent-request/visible-text';
import type { ChartRow } from './push-chart';

type Say = (key: string, values?: Record<string, string | number>) => string;

const MINUTE_SECONDS = 60;

/**
 * A recorded time in words: under 1 s for a run under a second, whole seconds under a minute,
 * then minutes and seconds. A fraction a hook wrote rounds to the nearest second.
 */
export function timeWords(seconds: number, say: Say): string {
  if (seconds < 1) return say('checks.push.time.underOne');
  const whole = Math.round(seconds);
  if (whole < MINUTE_SECONDS) return say('checks.push.time.seconds', { seconds: whole });
  return say('checks.push.time.minutes', { minutes: Math.floor(whole / MINUTE_SECONDS), seconds: whole % MINUTE_SECONDS });
}

export type ValueTone = 'time' | 'over' | 'failed' | 'quiet';

/** What stands at the end of a bar's row: its time, or the word for why it has none. */
export function valueWords(cell: LastCell, say: Say): { text: string; tone: ValueTone } {
  switch (cell.kind) {
    case 'time':
      return { text: timeWords(cell.seconds, say), tone: 'time' };
    case 'overBudget':
      return { text: timeWords(cell.seconds, say), tone: 'over' };
    case 'failed':
      return { text: say('checks.push.value.failed'), tone: 'failed' };
    case 'skipped':
      return { text: say('checks.push.value.skipped', { cause: cell.cause ?? 'none' }), tone: 'quiet' };
    case 'notRun':
      return { text: say('checks.push.status.notRun'), tone: 'quiet' };
  }
}

/** The last run in full, with the time a failure took and the reason a lane was skipped. */
function lastWords(cell: LastCell, say: Say): string {
  if (cell.kind === 'failed') return say('checks.push.status.failed', { time: timeWords(cell.seconds, say) });
  if (cell.kind === 'skipped') return say('checks.push.status.skipped', { cause: cell.cause ?? 'none' });
  return valueWords(cell, say).text;
}

/** A row in words, for its tooltip and for a reader who sees no bar: the last run, then its recent passes. */
export function rowWords({ last, passes }: ChartRow, say: Say): string {
  if (!passes) return lastWords(last, say);
  const low = timeWords(passes.low, say);
  const high = timeWords(passes.high, say);
  const range = passes.low === passes.high ? low : say('checks.push.range', { low, high });
  return say('checks.push.rowWords', { last: lastWords(last, say), range });
}

/** Recent pushes' note for a push: what it skipped, each with its cause, or that nothing ran. */
export function skippedWords(push: PushRun, say: Say): string | null {
  if (push.lanes.length === 0) return say('checks.push.recent.noLanes');
  const skipped = skippedLanes(push);
  if (skipped.length === 0) return null;
  const named = skipped.map((lane) => say('checks.push.recent.lane', { lane: visibleLine(lane.name), cause: lane.cause ?? 'none' }));
  return say('checks.push.recent.skipped', { lanes: named.join(', ') });
}
