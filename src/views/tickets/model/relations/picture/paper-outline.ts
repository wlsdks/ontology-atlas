/** The outlines of a ticket's two papers: round outside, and with a notch on each side of the seam between them. */

const CORNER_PX = 6;
const NOTCH_PX = 4.5;
const SLIM_CORNER_PX = 4;
const SLIM_NOTCH_PX = 3;

const turn = (radius: number, sweep: 0 | 1, x: number, y: number) => `a${radius} ${radius} 0 0 ${sweep} ${x} ${y}`;

/** The stub at the left, `width` wide. */
export const stubAtLeft = (width: number, height: number): string =>
  `M${CORNER_PX} 0H${width - NOTCH_PX}${turn(NOTCH_PX, 0, NOTCH_PX, NOTCH_PX)}V${height - NOTCH_PX}${turn(NOTCH_PX, 0, -NOTCH_PX, NOTCH_PX)}H${CORNER_PX}${turn(CORNER_PX, 1, -CORNER_PX, -CORNER_PX)}V${CORNER_PX}${turn(CORNER_PX, 1, CORNER_PX, -CORNER_PX)}z`;

/** The paper right of it, from `left` to `width`. */
export const paperAtRight = (left: number, width: number, height: number): string =>
  `M${left + NOTCH_PX} 0H${width - CORNER_PX}${turn(CORNER_PX, 1, CORNER_PX, CORNER_PX)}V${height - CORNER_PX}${turn(CORNER_PX, 1, -CORNER_PX, CORNER_PX)}H${left + NOTCH_PX}${turn(NOTCH_PX, 0, -NOTCH_PX, -NOTCH_PX)}V${NOTCH_PX}${turn(NOTCH_PX, 0, NOTCH_PX, -NOTCH_PX)}z`;

/** The stub across the top, `height` high. */
export const stubAcross = (width: number, height: number): string =>
  `M${CORNER_PX} 0H${width - CORNER_PX}${turn(CORNER_PX, 1, CORNER_PX, CORNER_PX)}V${height - NOTCH_PX}${turn(NOTCH_PX, 0, -NOTCH_PX, NOTCH_PX)}H${NOTCH_PX}${turn(NOTCH_PX, 0, -NOTCH_PX, -NOTCH_PX)}V${CORNER_PX}${turn(CORNER_PX, 1, CORNER_PX, -CORNER_PX)}z`;

/** The paper under it, from `top` to `height`. */
export const paperUnder = (top: number, width: number, height: number): string =>
  `M${NOTCH_PX} ${top}H${width - NOTCH_PX}${turn(NOTCH_PX, 0, NOTCH_PX, NOTCH_PX)}V${height - CORNER_PX}${turn(CORNER_PX, 1, -CORNER_PX, CORNER_PX)}H${CORNER_PX}${turn(CORNER_PX, 1, -CORNER_PX, -CORNER_PX)}V${top + NOTCH_PX}${turn(NOTCH_PX, 0, NOTCH_PX, -NOTCH_PX)}z`;

/** The strip that runs on under the paper of the narrow form, from under its lower edge. */
export const stripUnder = (from: number, width: number, height: number): string =>
  `M0 ${from}H${width}V${height - SLIM_CORNER_PX}${turn(SLIM_CORNER_PX, 1, -SLIM_CORNER_PX, SLIM_CORNER_PX)}H${SLIM_CORNER_PX}${turn(SLIM_CORNER_PX, 1, -SLIM_CORNER_PX, -SLIM_CORNER_PX)}z`;

/** A ticket without words: as it looks from its edge. */
export const slimPaper = (width: number, height: number): string =>
  `M${SLIM_CORNER_PX} 0H${width - SLIM_NOTCH_PX}${turn(SLIM_NOTCH_PX, 0, SLIM_NOTCH_PX, SLIM_NOTCH_PX)}V${height - SLIM_NOTCH_PX}${turn(SLIM_NOTCH_PX, 0, -SLIM_NOTCH_PX, SLIM_NOTCH_PX)}H${SLIM_CORNER_PX}${turn(SLIM_CORNER_PX, 1, -SLIM_CORNER_PX, -SLIM_CORNER_PX)}V${SLIM_CORNER_PX}${turn(SLIM_CORNER_PX, 1, SLIM_CORNER_PX, -SLIM_CORNER_PX)}z`;

/** One thing left for a person, hanging from `y`. */
export const hangingTab = (x: number, y: number): string => `M${x} ${y}h8v5${turn(2.5, 1, -2.5, 2.5)}h-3${turn(2.5, 1, -2.5, -2.5)}z`;
