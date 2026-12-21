import type { AgentActivity } from './running-board';

/**
 * The one time a Running line shows: how long what it names has been so. While its row is active
 * the time counts seconds; with no new sign it shows whole minutes, so from 66 s it changes at
 * most once a minute and a still number never looks like live work.
 */

/** Keys in the `workStatus` message namespace, each with the values it takes. */
export type StepAgeText =
  | { key: 'age.seconds'; values: { seconds: number } }
  | { key: 'age.minutesSeconds'; values: { minutes: number; seconds: number } }
  | { key: 'age.minutes'; values: { minutes: number } }
  | { key: 'age.hours'; values: { hours: number; minutes: number } };

export interface StepAge {
  text: StepAgeText;
  /** When the text next changes, so the page redraws the time no sooner. */
  nextChangeAtMs: number;
}

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;

/**
 * The time of a line that has been so since `sinceMs`, at `nowMs`. `active`: seconds, then minutes
 * and seconds, then hours and minutes. Otherwise whole minutes, at least one, then hours and
 * minutes. A `sinceMs` after `nowMs` reads zero.
 */
export function stepAgeOf(sinceMs: number, nowMs: number, activity: AgentActivity): StepAge {
  const elapsed = Math.max(0, nowMs - sinceMs);
  const hours = Math.floor(elapsed / HOUR_MS);
  const minutes = Math.floor(elapsed / MINUTE_MS);
  if (hours > 0) {
    return { text: { key: 'age.hours', values: { hours, minutes: minutes % 60 } }, nextChangeAtMs: sinceMs + (minutes + 1) * MINUTE_MS };
  }
  if (activity !== 'active') {
    const shown = Math.max(1, minutes);
    return { text: { key: 'age.minutes', values: { minutes: shown } }, nextChangeAtMs: sinceMs + (shown + 1) * MINUTE_MS };
  }
  const seconds = Math.floor(elapsed / SECOND_MS);
  const nextChangeAtMs = sinceMs + (seconds + 1) * SECOND_MS;
  if (minutes === 0) return { text: { key: 'age.seconds', values: { seconds } }, nextChangeAtMs };
  return { text: { key: 'age.minutesSeconds', values: { minutes, seconds: seconds % 60 } }, nextChangeAtMs };
}
