import type { TicketRow } from '@/shared/contract/tickets';

import type { StepOfTicket } from './steps-of-ticket';
import { isWorkedOn } from '@/shared/lib/tickets/ticket-standing';

/** A step that ends sooner is not named: most take a second or less, and a line of them would only flicker. */
export const NAMED_AFTER_MS = 3_000;
/** An agent that did nothing for so long is said to be still: between two steps it thinks for less. */
export const STILL_AFTER_MS = 60_000;

/** What the line over an open ticket says; `null` where it has nothing to say. */
export type DoingNow = { kind: 'runs'; step: StepOfTicket['step'] } | { kind: 'still'; sinceMs: number } | null;

/**
 * The step that has run longest, once it has run for a while; where none runs, since when nothing did.
 * `nextAtMs` is when it will say something else if nothing happens until then. O(steps).
 */
export function doingNow(row: TicketRow, steps: readonly StepOfTicket[], nowMs: number): { now: DoingNow; nextAtMs: number | null } {
  if (!isWorkedOn(row) || row.agentNow !== 'works' || steps.length === 0) return { now: null, nextAtMs: null };
  const running = steps.filter(({ step }) => step.endedAtMs === null);
  if (running.length > 0) {
    const longest = running.reduce((one, other) => (other.step.startedAtMs < one.step.startedAtMs ? other : one)).step;
    const namedAtMs = longest.startedAtMs + NAMED_AFTER_MS;
    return namedAtMs <= nowMs ? { now: { kind: 'runs', step: longest }, nextAtMs: null } : { now: null, nextAtMs: namedAtMs };
  }
  const sinceMs = Math.max(...steps.map(({ step }) => step.endedAtMs!));
  const stillAtMs = sinceMs + STILL_AFTER_MS;
  return stillAtMs <= nowMs ? { now: { kind: 'still', sinceMs }, nextAtMs: null } : { now: null, nextAtMs: stillAtMs };
}
