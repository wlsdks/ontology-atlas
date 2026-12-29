import type { TicketRow } from '@/shared/contract/tickets';

import type { StepOfTicket } from './steps-of-ticket';
import { isWorkedOn } from './ticket-groups';

/** A step that ends sooner is not named: most take a second or less, and a line of them would only flicker. */
export const NAMED_AFTER_MS = 3_000;

/** What the line over an open ticket says; `null` where it has nothing to say. */
export type DoingNow = { kind: 'runs'; step: StepOfTicket['step'] } | { kind: 'works' } | null;

/**
 * The step that has run longest, once it has run for a while, else that the agent works. `nextAtMs` is when a step
 * that runs now will have run long enough. O(steps).
 */
export function doingNow(row: TicketRow, steps: readonly StepOfTicket[], nowMs: number): { now: DoingNow; nextAtMs: number | null } {
  if (!isWorkedOn(row) || row.agentNow !== 'works') return { now: null, nextAtMs: null };
  const running = steps.filter(({ step }) => step.endedAtMs === null);
  const longest = running.reduce<StepOfTicket | null>((one, other) => (one === null || other.step.startedAtMs < one.step.startedAtMs ? other : one), null);
  if (longest === null) return { now: { kind: 'works' }, nextAtMs: null };
  const namedAtMs = longest.step.startedAtMs + NAMED_AFTER_MS;
  return namedAtMs <= nowMs ? { now: { kind: 'runs', step: longest.step }, nextAtMs: null } : { now: { kind: 'works' }, nextAtMs: namedAtMs };
}
