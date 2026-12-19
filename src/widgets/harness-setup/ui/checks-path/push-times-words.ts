import { skippedLanes, type LastCell, type PushRun, type PushTimesRow } from '../../model/checks-path/push-times';
import { visibleLine } from '@/shared/lib/agent-request/visible-text';

type Say = (key: string, values?: Record<string, string | number>) => string;

const MINUTE_SECONDS = 60;
/** Stands in for one value so a sentence splits around it; translated copy never holds it. */
const SLOT = '\u2063';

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

/** A sentence split around one of its values, so that value can wear its own ink. */
export function aroundSlot(say: Say, key: string, values: Record<string, string | number>, slot: string): [string, string] {
  const [before = '', after = ''] = say(key, { ...values, [slot]: SLOT }).split(SLOT);
  return [before, after];
}

/** The branches a push line names: the first, and the words for how many more; null for none. */
export function branchWords(branches: readonly string[], say: Say): { first: string; more: [string, string] | null } | null {
  const [first, ...rest] = branches.map(visibleLine);
  if (first === undefined) return null;
  return { first, more: rest.length === 0 ? null : aroundSlot(say, 'checks.push.branchMore', { count: rest.length }, 'branch') };
}

/** The same branches as one plain line, for a tooltip or a copy. */
export function branchLine(branches: readonly string[], say: Say): string | null {
  const words = branchWords(branches, say);
  if (!words) return null;
  return words.more ? words.more[0] + words.first + words.more[1] : words.first;
}

/** A lane row's Last cell; `tone` names the ink its words carry. */
export function lastWords(cell: LastCell, say: Say): { text: string; tone: 'value' | 'error' | 'quiet' } {
  switch (cell.kind) {
    case 'time':
    case 'overBudget':
      return { text: timeWords(cell.seconds, say), tone: 'value' };
    case 'failed':
      return { text: say('checks.push.status.failed', { time: timeWords(cell.seconds, say) }), tone: 'error' };
    case 'skipped':
      return { text: say('checks.push.status.skipped', { cause: cell.cause ?? 'none' }), tone: 'quiet' };
    case 'notRun':
      return { text: say('checks.push.status.notRun'), tone: 'quiet' };
  }
}

/**
 * A range cell: `{low}–{high}` over a band; one pass as its time (or the count alone when it is
 * the last push's own run) over a bare track; no pass as words with no track at all.
 */
export function rangeWords(row: PushTimesRow, say: Say): { text: string; figure: boolean; track: boolean } {
  if (row.range) return { text: say('checks.push.range', { low: timeWords(row.range.low, say), high: timeWords(row.range.high, say) }), figure: true, track: true };
  if (row.onePass) {
    const place = row.onePass.last ? 'last' : 'other';
    return { text: say('checks.push.rangeOne', { place, time: timeWords(row.onePass.seconds, say) }), figure: false, track: true };
  }
  return { text: say('checks.push.rangeZero'), figure: false, track: false };
}

/** Recent pushes' note for a push: what it skipped, each with its cause, or that nothing ran. */
export function skippedWords(push: PushRun, say: Say): string | null {
  if (push.lanes.length === 0) return say('checks.push.recent.noLanes');
  const skipped = skippedLanes(push);
  if (skipped.length === 0) return null;
  const named = skipped.map((lane) => say('checks.push.recent.lane', { lane: visibleLine(lane.name), cause: lane.cause ?? 'none' }));
  return say('checks.push.recent.skipped', { lanes: named.join(', ') });
}
