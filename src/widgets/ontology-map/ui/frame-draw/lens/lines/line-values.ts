import type { BowSteps } from "./bow";

/** The look of a lens's lines, in screen px at every zoom. */
export const LINE_PX = 2;
export const WEAK_LINE_PX = 1.25;
export const CHOSEN_LINE_PX = 3;
export const HOVER_GAIN_PX = 1;
export const CASING_PX = 2;
/** From a disc's edge to the line, and to the arrowhead's tip. */
export const DISC_GAP_PX = 4;

export const HEAD_PX = 9;
/** Kept clear for a line's arrowhead whatever its state: as large as when chosen, and moved back as far as a pointed disc grows. */
export const HEAD_KEPT_LONG_PX = 14;
export const HEAD_KEPT_HALF_PX = 5.5;
/** Round the point where two lines cross, half the side of what a dim name may not cover: under it the two would seem to swap ends. */
export const CROSSING_KEPT_HALF_PX = 4;
/** The piece of a line at its start that no name of an end may cover. */
export const START_KEPT_PX = 12;

export const RISE_MIN_PX = 26;
export const RISE_SHARE = 0.08;
export const CLOSE_ENDS_PX = 140;
export const LIT_DISC_CLEAR_PX = 6;
/** What a stub keeps from every disc and dot while an angle allows it, the wider first, so it never seems to end at one. */
export const STUB_CLEAR_TRIES_PX: readonly number[] = [6, 3, 0];
export const ENDS_APART_PX = 14;
export const SHORT_LINE_PX = 96;

export const BOW_TRIES: readonly BowSteps[] = [1, 2];
export const CLOSE_BOW_TRIES: readonly BowSteps[] = [1, 2, 3];
export const BOW_FAULT = {
  sameAsOpposite: 1000, numberOffMap: 300, headOnLitName: 200, numberOnHead: 200, nearLitDisc: 100, headsMeet: 60, lineOnHead: 60, crossesLitName: 40,
  numberOnLine: 30, crossesTitle: 20, numberOnTitle: 25, crossesDomainDisc: 15, endsMeet: 15, crossesLine: 10, extraStep: 6, crossesDimName: 4, crossesDimDisc: 2, rightOfTravel: 1,
} as const;
/** A line that keeps its bow through a zoom takes another step on the same side from this much wrong. */
export const BOW_FAULT_TO_MEND = 100;

/** What is wrong with a side for an end's name; from `SEAT_FAULT_TO_LEAVE` a name leaves the side it holds. */
export const SEAT_FAULT = { coversHead: 1000, offMap: 600, onLitDisc: 500, onKeptName: 400, coversStart: 300, crossesLine: 20, onDimDisc: 8, leavesSide: 5 } as const;
export const SEAT_FAULT_TO_LEAVE = 300;

/** Shares of a line's visible part its number tries, the middle first. */
export const NUMBER_SHARES: readonly number[] = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.2, 0.8];
export const NUMBERS_APART_PX = 2;
/** The band of ground kept outside a number's outline. */
export const NUMBER_EDGE_PX = 1.5;
/** A disc from this radius holds its number at its centre; a smaller one would be hidden by it. */
export const NUMBER_ON_DISC_FROM_PX = 11;

export const STUB_PX = 22;
export const STUB_LONG_PX = 40;
export const STUB_DASH: number[] = [4, 4];
/** The angles a stub tries: 0 points right, -90 up. */
export const STUB_ANGLES: readonly number[] = [-45, -135, 45, 135, -90, 90, 180, 0];
/** The angles halfway between them, for a stub that finds none of those free. */
export const STUB_ANGLES_BETWEEN: readonly number[] = [-22.5, -67.5, -157.5, -112.5, 22.5, 67.5, 157.5, 112.5];
export const ROW_GAP_PX = 4;

export const NUMBER_PRESS_PX = 24;
