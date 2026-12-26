import type { Box, MoruSize, Point, WindowSize } from './body';
import { nearestClearSpot } from './clear-spot';
import { firstPlace, placeInWindow, type KeptPlace, type RailRoom } from './kept-place';

const SMALLEST: MoruSize = 32;
/** Farther than this from where he was put he would seem lost, so he goes to the place he is known at. */
const NEAR_HIS_PLACE = 96;

export interface MoruSpot {
  feet: Point;
  /** What he is drawn at here: the chosen size, or the smallest where that one has no room. */
  size: MoruSize;
  /** He stands in his first place on the rail, and carries the word for the talk. */
  onRail: boolean;
}

export interface Screen {
  window: WindowSize;
  rail: RailRoom | null;
  mapLineTop: number | null;
  controls: readonly Box[];
}

/**
 * Where he stands on this screen, clear of its controls: where he was put; there, but small, or small
 * and at most {@link NEAR_HIS_PLACE} away; else his first place, or beside it at his size. What was chosen and kept is only read,
 * so the next screen asks again from the start. O(c³) at worst against c controls.
 */
export function standingSpot(kept: KeptPlace | null, chosen: MoruSize, { window, rail, mapLineTop, controls }: Screen): MoruSpot {
  const isClear = (feet: Point, size: MoruSize) => nearestClearSpot(feet, size, window, controls, 0) !== null;
  if (kept) {
    const place = placeInWindow(kept, chosen, window);
    if (isClear(place, chosen)) return { feet: place, size: chosen, onRail: false };
    const near = nearestClearSpot(placeInWindow(kept, SMALLEST, window), SMALLEST, window, controls, NEAR_HIS_PLACE);
    if (near) return { feet: near, size: SMALLEST, onRail: false };
  }
  const first = { size: chosen, ...firstPlace(chosen, window, rail, mapLineTop) };
  const smallFirst = { size: SMALLEST, ...firstPlace(SMALLEST, window, rail, mapLineTop) };
  if ((first.onRail || !kept) && isClear(first.feet, chosen)) return first;
  // Nobody chose this place, so there his size counts for more.
  const nearFirst = kept ? null : nearestClearSpot(first.feet, chosen, window, controls, NEAR_HIS_PLACE);
  if (nearFirst) return { feet: nearFirst, size: chosen, onRail: false };
  if ((smallFirst.onRail || !kept) && isClear(smallFirst.feet, SMALLEST)) return smallFirst;
  const from = kept ? placeInWindow(kept, SMALLEST, window) : smallFirst.feet;
  return { feet: nearestClearSpot(from, SMALLEST, window, controls) ?? from, size: SMALLEST, onRail: false };
}
