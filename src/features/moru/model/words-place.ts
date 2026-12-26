import { MORU_BODY, type MoruSize, type Point, type WindowSize } from './body';

const FROM_FEET: Readonly<Record<MoruSize, number>> = { 32: 40, 64: 40, 128: 66 };
const FROM_WINDOW = 16;

/** Where a box of words stands: beside him on the side with more room, level with his feet or his head. */
export interface WordsPlace {
  /** The side of him the box is on. */
  side: 'left' | 'right';
  level: 'head' | 'feet';
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
  maxWidth: number;
}

/** Constant time. */
export function wordsPlace(feet: Point, size: MoruSize, window: WindowSize): WordsPlace {
  const isRight = feet.x < window.width / 2;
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
