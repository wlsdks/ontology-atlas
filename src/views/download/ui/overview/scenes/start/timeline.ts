import { between, smooth } from '../../../../lib/scene/easing';

/** When the facts of the first picture happen, in seconds. */
export const LIST_SAVED = 0.2;
export const REFUND_SAVED = 0.6;
export const STOCK_SAVED = 0.8;
export const TOTAL_SAVED = 1.2;
export const PAYER_SAVED = 2.6;
/** The second task has reached the part the first one changed. */
export const OVERLAPS = 3.1;
export const ASKS = 5;
export const TESTED = 6.8;
export const REPORTS = 7.2;
export const TOTAL = 8.8;

/** How long a line runs from a terminal to its part, and how long the question and the report rise. */
export const RUNS = 0.5;
export const RISES = 0.45;

/** How far a part of the map is lit, and how far its light has turned from white to its own colour. */
export interface PartLight {
  readonly share: number;
  readonly hue: 'amber' | 'lilac';
  readonly turned: number;
}

const lit = (t: number, saved: number) => smooth(between(t, saved + 0.35, saved + 0.8));
const turn = (t: number, from: number) => smooth(between(t, from, from + RISES));

/** White where one task saved a file, lilac where two did, amber under the task that asks. */
export const lightsAt = (t: number): Readonly<Record<string, PartLight>> => ({
  inventory: { share: 0.7 * lit(t, STOCK_SAVED), hue: 'amber', turned: 0 },
  order: { share: 0.7 * lit(t, LIST_SAVED), hue: 'amber', turned: 0 },
  support: { share: (0.7 + 0.15 * turn(t, ASKS)) * lit(t, REFUND_SAVED), hue: 'amber', turned: turn(t, ASKS) },
  payment: { share: (0.7 + 0.65 * turn(t, OVERLAPS)) * lit(t, TOTAL_SAVED), hue: 'lilac', turned: turn(t, OVERLAPS) },
});
