import { hitBox, MORU_BODY, type MoruSize, type Point } from '../model/body';

export const LEDGE_SIZE = 64 satisfies MoruSize;

/** His feet, from the point of the ledge he stands at. */
export const LEDGE_FEET: Point = { x: 0, y: -3 };

const cell = MORU_BODY[LEDGE_SIZE].feet;
export const LEDGE_CELL = { left: LEDGE_FEET.x - cell.x, top: LEDGE_FEET.y - cell.y, width: LEDGE_SIZE, height: LEDGE_SIZE };

const hit = hitBox(LEDGE_FEET, LEDGE_SIZE);
const FOCUS_RING_PX = 2;
/** Its ring ends at the ledge: what lies under it takes its own presses. */
export const LEDGE_DOOR = { left: hit.left, top: hit.top, width: hit.right - hit.left, height: -hit.top - FOCUS_RING_PX };
