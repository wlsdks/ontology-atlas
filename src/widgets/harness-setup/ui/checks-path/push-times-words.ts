import type { LastCell } from '../../model/checks-path/push-times';
import { visibleLine } from './visible-text';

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

/** The branches a push line names, the first and how many more; null for none. */
export function branchWords(branches: readonly string[], say: Say): string | null {
  const [first, ...rest] = branches.map(visibleLine);
  if (first === undefined) return null;
  return rest.length === 0 ? first : say('checks.push.branchMore', { branch: first, count: rest.length });
}

/** A row's Last cell; `tone` names the ink a word carries beside its text. */
export function lastWords(cell: LastCell, say: Say): { text: string; tone: 'error' | 'warning' | null } {
  switch (cell.kind) {
    case 'time':
      return { text: timeWords(cell.seconds, say), tone: null };
    case 'failed':
      return { text: say('checks.push.status.failed', { time: timeWords(cell.seconds, say) }), tone: 'error' };
    case 'overBudget':
      return { text: say('checks.push.overBudget', { time: timeWords(cell.seconds, say) }), tone: 'warning' };
    case 'skipped':
      return { text: say('checks.push.status.skipped', { cause: cell.cause ?? 'none' }), tone: null };
    case 'notRun':
      return { text: say('checks.push.status.notRun'), tone: null };
  }
}

/** A range cell's text: `{low}–{high}`, or the line that says how many passes make one. */
export function rangeWords(range: { low: number; high: number } | null, say: Say): string {
  if (!range) return say('checks.push.rangeNone');
  return say('checks.push.range', { low: timeWords(range.low, say), high: timeWords(range.high, say) });
}
