import { between, clamp } from '../scene/easing';

/** How a phone's finger goes through the parts: each has one length of the way, counted from its own number. */

/** The last of a part's length brings the next one. */
const COMES = 0.3;
/** So much of its length a part's pieces take; then it stands to be read. */
const PLAYED = 0.58;

/** How far part `index` has come over the one before; the first stands from the start. */
export const cameAt = (turn: number, index: number): number => (index === 0 ? 1 : between(turn, index - COMES, index));

/** How far the pieces of part `index` have come in. */
export const playedAt = (turn: number, index: number): number => between(turn, index, index + PLAYED);

/** How clearly its words are seen: they go before the next ones come, so two never stand in one place. */
export const wordsAt = (turn: number, index: number, last: number): number =>
  (index === 0 ? 1 : between(cameAt(turn, index), 0.5, 0.95)) * (index === last ? 1 : 1 - between(cameAt(turn, index + 1), 0, 0.4));

/** A push shorter than this share of a part's way in is taken back. */
const PUSHED = 0.15;

/** Where the picture goes on to once the page rests: `stops[index]` are the moments of a part, up to 1, at which something is there and no piece is half in. */
export function settledAt(turn: number, isForward: boolean, stops: readonly (readonly number[])[]): number {
  const index = clamp(Math.floor(turn), 0, stops.length - 1);
  const come = index + 1 < stops.length ? cameAt(turn, index + 1) : 0;
  const begun = (part: number) => part + stops[part]![0]! * PLAYED;
  if (come > 0) return come > (isForward ? PUSHED : 1 - PUSHED) ? begun(index + 1) : index + 1 - COMES;
  const played = playedAt(turn, index);
  if (turn === 0 || played === 1) return turn;
  if (isForward) return index + stops[index]!.find((stop) => stop >= played)! * PLAYED;
  const rests = stops[index]!.findLast((stop) => stop <= played);
  if (rests !== undefined) return index + rests * PLAYED;
  const before = Math.max(0, index - COMES);
  return turn - before < begun(index) - turn ? before : begun(index);
}
