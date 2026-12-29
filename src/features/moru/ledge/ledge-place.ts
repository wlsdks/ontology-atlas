import { hitBox, MORU_BODY, type MoruSize, type Point } from '../model/body';

export const LEDGE_SIZE = 64 satisfies MoruSize;

/** His feet, from the point of the ledge he stands at. */
export const LEDGE_FEET: Point = { x: 0, y: -3 };

const cell = MORU_BODY[LEDGE_SIZE].feet;
export const LEDGE_CELL = { left: LEDGE_FEET.x - cell.x, top: LEDGE_FEET.y - cell.y, width: LEDGE_SIZE, height: LEDGE_SIZE };

const hit = hitBox(LEDGE_FEET, LEDGE_SIZE);
/** Its ring ends over the ledge, and 24 px round the middle of a day under it stay clear: the day takes its own presses (WCAG 2.5.8). */
const CLEAR_OF_LEDGE_PX = 6;
export const LEDGE_DOOR = { left: hit.left, top: hit.top, width: hit.right - hit.left, height: -hit.top - CLEAR_OF_LEDGE_PX };
