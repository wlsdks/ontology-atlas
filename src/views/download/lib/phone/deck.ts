import { between } from '../scene/easing';

/** The first part of a stop's way brings it; in the rest it stands to be read. */
const ARRIVES = 0.42;

/** How far a stop has come at a place of the finger's way, both counted in stops; the first one stands from the start. */
export const arrivedAt = (turn: number, stop: number): number => (stop === 0 ? 1 : between(turn, stop - ARRIVES, stop));

/** The stop whose words stand there. */
export const frontAt = (turn: number, stops: number): number => {
  let front = 0;
  while (front + 1 < stops && arrivedAt(turn, front + 1) > 0.5) front += 1;
  return front;
};

/** How clearly a stop's words are seen: they go before the next ones come, so two never stand in one place. */
export const wordsAt = (turn: number, stop: number): number => (stop === 0 ? 1 : between(arrivedAt(turn, stop), 0.55, 0.95)) * (1 - between(arrivedAt(turn, stop + 1), 0.05, 0.4));

/** A push shorter than this share of a stop's way there is taken back. */
const PUSHED = 0.12;

/** Where the page comes to rest between two stops the picture goes on the way it was pushed: nothing is left half way. */
export function settled(turn: number, isForward: boolean): number {
  const stop = Math.ceil(turn);
  const come = (turn - (stop - ARRIVES)) / ARRIVES;
  if (stop === 0 || come <= 0) return turn;
  return come > (isForward ? PUSHED : 1 - PUSHED) ? stop : stop - ARRIVES;
}
