import { MORU_BODY, type Box, type MoruSize, type Point, type WindowSize } from './body';
import { placeInCorner, placeInWindow, type KeptPlace, type CornerSpot } from './kept-place';

const CONTROL_GAP = 4;

export interface MoruSpot {
  feet: Point;
  size: MoruSize;
}

export interface Screen {
  window: WindowSize;
  corner: CornerSpot;
  controls: readonly Box[];
}

/**
 * Where he was put while he meets no control there, else his corner. The largest of him is as large as chosen
 * wherever that covers no control, and medium where it would; the bar keeps the corner free for medium. Linear in the controls.
 */
export function standingSpot(kept: KeptPlace | null, chosen: MoruSize, { window, corner, controls }: Screen): MoruSpot {
  const isFree = ({ feet, size }: MoruSpot) => controls.every((control) => isClearOf(control, feet, size));
  const sizes: readonly MoruSize[] = chosen === 128 ? [128, 64] : [chosen];
  const puts = kept ? sizes.map((size) => ({ feet: placeInWindow(kept, size, window), size })) : [];
  const corners = sizes.map((size) => ({ feet: placeInCorner(corner, size, window), size }));
  return [...puts, ...corners].find(isFree) ?? corners[corners.length - 1]!;
}

function isClearOf(control: Box, feet: Point, size: MoruSize): boolean {
  const { width, height } = MORU_BODY[size];
  return feet.x + width / 2 + CONTROL_GAP <= control.left || feet.x - width / 2 - CONTROL_GAP >= control.right
    || feet.y + CONTROL_GAP <= control.top || feet.y - height - CONTROL_GAP >= control.bottom;
}
