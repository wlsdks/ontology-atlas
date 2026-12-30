import { clamp } from '../../../../lib/scene/easing';

/** A box of words on the stage: what lies under it gives way, wholly inside and less and less around it. */
export interface QuietBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
  /** How far the map gives way inside, 0..1. */
  strength: number;
  /** The pixels around the box over which the map comes back. */
  margin: number;
}

/** What is left of the map at a point, from 1 far from every word to 0 under one. */
export function clearOfWords(boxes: readonly QuietBox[], x: number, y: number): number {
  let left = 1;
  for (const box of boxes) {
    const away = Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom));
    left = Math.min(left, 1 - box.strength * (1 - clamp(away / box.margin)));
  }
  return left;
}
