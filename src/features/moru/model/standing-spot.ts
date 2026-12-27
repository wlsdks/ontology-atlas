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

/** Where he was put while he meets no control there, else his corner, which every screen keeps free. Linear in the controls. */
export function standingSpot(kept: KeptPlace | null, size: MoruSize, { window, corner, controls }: Screen): MoruSpot {
  const put = kept && placeInWindow(kept, size, window);
  return { feet: put && controls.every((control) => isClearOf(control, put, size)) ? put : placeInCorner(corner, size, window), size };
}

function isClearOf(control: Box, feet: Point, size: MoruSize): boolean {
  const { width, height } = MORU_BODY[size];
  return feet.x + width / 2 + CONTROL_GAP <= control.left || feet.x - width / 2 - CONTROL_GAP >= control.right
    || feet.y + CONTROL_GAP <= control.top || feet.y - height - CONTROL_GAP >= control.bottom;
}
