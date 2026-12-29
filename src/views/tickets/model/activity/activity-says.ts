import type { TicketFile } from '@/shared/contract/tickets';
import { TRAIL_WINDOW_MS } from '@/shared/lib/work-status/signals/step-trail';

import { changedMs } from '../place-size';
import type { StepOfTicket } from '../steps-of-ticket';
import { commandOf, endedMs, isTest, outcomeOf } from './check-outcome';

const MINUTE_MS = 60_000;
const FAILS_AGAIN_AND_AGAIN = 3;
const NOTHING_NEW_AFTER_MS = 5 * MINUTE_MS;

/** The one thing the last quarter of an hour comes to. */
export type ActivitySays =
  | { kind: 'nothing' }
  | { kind: 'fails-again'; count: number }
  | { kind: 'still'; minutes: number }
  | { kind: 'first-test-runs' }
  /** `failedBefore`: how often tests failed right before the last one ended. */
  | { kind: 'last-test'; ended: 'passed' | 'failed' | 'not-known'; failedBefore: number; runsAgain: boolean }
  | { kind: 'edited'; minutes: number; files: number };

/** How many of `runs`, the newest first, failed one after the other. */
function failedInARow(runs: readonly StepOfTicket[]): number {
  const firstOther = runs.findIndex((run) => outcomeOf(run) !== 'failed');
  return firstOther === -1 ? runs.length : firstOther;
}

/** The most a command failed in a row up to now; what was done between its runs does not count, nor does a run that still goes on. */
function mostFailedInARow(steps: readonly StepOfTicket[]): number {
  const runsOf = new Map<string, StepOfTicket[]>();
  for (const of of steps) {
    // Of a script nothing but its program is told until its whole command is seen.
    const isNameless = of.command === null && of.step.line.scriptLines !== null;
    if (of.step.tool !== 'Bash' || isNameless || outcomeOf(of) === 'running') continue;
    const command = commandOf(of);
    runsOf.set(command, [...(runsOf.get(command) ?? []), of]);
  }
  return Math.max(0, ...[...runsOf.values()].map(failedInARow));
}

/** `steps` come the newest first, and all lie in the window. O(steps + files). */
export function activitySays(steps: readonly StepOfTicket[], files: readonly TicketFile[], nowMs: number): ActivitySays {
  if (steps.length === 0) return { kind: 'nothing' };
  const count = mostFailedInARow(steps);
  if (count >= FAILS_AGAIN_AND_AGAIN) return { kind: 'fails-again', count };

  const ends = steps.map(endedMs);
  const stillMs = ends.includes(null) ? 0 : nowMs - Math.max(...ends.map(Number));
  if (stillMs >= NOTHING_NEW_AFTER_MS) return { kind: 'still', minutes: Math.floor(stillMs / MINUTE_MS) };

  const tests = steps.filter(isTest);
  const ended = tests.filter((test) => outcomeOf(test) !== 'running');
  const [last] = ended;
  if (last) {
    const outcome = outcomeOf(last);
    return { kind: 'last-test', ended: outcome === 'running' ? 'not-known' : outcome, failedBefore: failedInARow(ended.slice(1)), runsAgain: tests.length > ended.length };
  }
  if (tests.length > 0) return { kind: 'first-test-runs' };

  const sinceMs = Math.max(nowMs - TRAIL_WINDOW_MS, Math.min(...steps.map(({ step }) => step.startedAtMs)));
  return { kind: 'edited', minutes: Math.max(1, Math.ceil((nowMs - sinceMs) / MINUTE_MS)), files: files.filter((file) => changedMs(file) >= sinceMs).length };
}
