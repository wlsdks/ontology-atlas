import type { AgentActivity } from './running-board';

/** How far back Monitor looks: fifteen minutes. */
export const RUN_CLOCK_SPAN_S = 900;

/**
 * The one time a line shows: how long what it names has been so. Seconds only in an
 * active row's first minute; from then whole minutes, then hours, each changing at most once a
 * minute, so a number never ticks faster than a reader can use it.
 */

/** Keys in the `workStatus` message namespace, each with the values it takes. */
export type StepAgeText =
  | { key: 'age.seconds'; values: { seconds: number } }
  | { key: 'age.minutes'; values: { minutes: number } }
  | { key: 'age.hours'; values: { hours: number; minutes: number } }
  | { key: 'age.days'; values: { days: number } };

export interface StepAge {
  text: StepAgeText;
  /** When the text next changes, so the page redraws the time no sooner. */
  nextChangeAtMs: number;
}

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/**
 * The time of a line that has been so since `sinceMs`, at `nowMs`: seconds while `active` and under
 * a minute; otherwise whole minutes, at least one; past an hour hours and minutes. A `sinceMs` after
 * `nowMs` reads zero.
 */
export function stepAgeOf(sinceMs: number, nowMs: number, activity: AgentActivity): StepAge {
  const elapsed = Math.max(0, nowMs - sinceMs);
  const hours = Math.floor(elapsed / HOUR_MS);
  const minutes = Math.floor(elapsed / MINUTE_MS);
  if (hours > 0) {
    return { text: { key: 'age.hours', values: { hours, minutes: minutes % 60 } }, nextChangeAtMs: sinceMs + (minutes + 1) * MINUTE_MS };
  }
  if (activity === 'active' && minutes === 0) {
    const seconds = Math.floor(elapsed / SECOND_MS);
    return { text: { key: 'age.seconds', values: { seconds } }, nextChangeAtMs: sinceMs + (seconds + 1) * SECOND_MS };
  }
  const shown = Math.max(1, minutes);
  return { text: { key: 'age.minutes', values: { minutes: shown } }, nextChangeAtMs: sinceMs + (shown + 1) * MINUTE_MS };
}

/** About how long ago something ended, in its one largest unit; `null` in the first minute. */
export function roundAgeOf(sinceMs: number, nowMs: number): StepAgeText | null {
  const elapsed = nowMs - sinceMs;
  if (elapsed < MINUTE_MS) return null;
  if (elapsed < HOUR_MS) return { key: 'age.minutes', values: { minutes: Math.floor(elapsed / MINUTE_MS) } };
  if (elapsed < DAY_MS) return { key: 'age.hours', values: { hours: Math.floor(elapsed / HOUR_MS), minutes: 0 } };
  return { key: 'age.days', values: { days: Math.floor(elapsed / DAY_MS) } };
}
