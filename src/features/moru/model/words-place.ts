import { MORU_BODY, type MoruSize, type Point, type WindowSize } from './body';

const FROM_FEET: Readonly<Record<MoruSize, number>> = { 32: 40, 64: 40, 128: 66 };
const FROM_WINDOW = 16;
/** As low as the title bar reaches, where a box beside his head would lie on its buttons. */
const TITLE_BAR_PX = 44;
const BELOW_FEET = 9;
const PAST_FEET = 34;

/** Where a box of words stands: beside him on the side with more room, level with his feet or his head, or under him. */
export interface WordsPlace {
  /** The side of him the box is on. */
  side: 'left' | 'right';
  level: 'head' | 'feet' | 'below';
  /** From the box's edge nearer the window's side to the middle of his feet, for a box under him. */
  feetFromEdge?: number;
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
  maxWidth: number;
}

/** Constant time. */
export function wordsPlace(feet: Point, size: MoruSize, window: WindowSize, isOnTheLedge = false): WordsPlace {
  const isRight = feet.x < window.width / 2;
  if (!isOnTheLedge && feet.y - MORU_BODY[size].height < TITLE_BAR_PX) {
    const feetFromSide = isRight ? feet.x : window.width - feet.x;
    const fromSide = Math.max(FROM_WINDOW, feetFromSide - PAST_FEET);
    return {
      side: isRight ? 'right' : 'left',
      level: 'below',
      ...(isRight ? { left: fromSide } : { right: fromSide }),
      top: feet.y + BELOW_FEET,
      maxWidth: Math.max(0, window.width - fromSide - FROM_WINDOW),
      feetFromEdge: feetFromSide - fromSide,
    };
  }
  const isHead = feet.y < window.height / 2;
  const fromSide = (isRight ? feet.x : window.width - feet.x) + FROM_FEET[size];
  return {
    side: isRight ? 'right' : 'left',
    level: isHead ? 'head' : 'feet',
    ...(isRight ? { left: fromSide } : { right: fromSide }),
    ...(isHead
      ? { top: Math.max(FROM_WINDOW, feet.y - MORU_BODY[size].height) }
      : { bottom: Math.max(FROM_WINDOW, window.height - feet.y) }),
    maxWidth: Math.max(0, window.width - fromSide - FROM_WINDOW),
  };
}
