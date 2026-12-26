import { MORU_BODY, type MoruSize, type Point, type WindowSize } from './body';

/** Where a person put him: the feet's distance to the nearer edge each way, so a corner stays a corner in any window. */
export interface KeptPlace {
  side: 'left' | 'right';
  fromSide: number;
  end: 'top' | 'bottom';
  fromEnd: number;
}

const WINDOW_GAP = 4;

const FROM_CORNER = 32;

/** The four places of his menu: as far from the two edges as a word for a corner promises. */
export const CORNER_PLACES = {
  topLeft: { side: 'left', fromSide: FROM_CORNER, end: 'top', fromEnd: FROM_CORNER },
  topRight: { side: 'right', fromSide: FROM_CORNER, end: 'top', fromEnd: FROM_CORNER },
  bottomLeft: { side: 'left', fromSide: FROM_CORNER, end: 'bottom', fromEnd: FROM_CORNER },
  bottomRight: { side: 'right', fromSide: FROM_CORNER, end: 'bottom', fromEnd: FROM_CORNER },
} as const satisfies Record<string, KeptPlace>;
export type MoruCorner = keyof typeof CORNER_PLACES;

/** Constant time. */
export function keepPlace(feet: Point, window: WindowSize): KeptPlace {
  const left = feet.x <= window.width / 2;
  const top = feet.y <= window.height / 2;
  return {
    side: left ? 'left' : 'right',
    fromSide: left ? feet.x : window.width - feet.x,
    end: top ? 'top' : 'bottom',
    fromEnd: top ? feet.y : window.height - feet.y,
  };
}

/** The kept place in this window, drawn whole inside it. The kept numbers never change here, so he comes back when the window grows. Constant time. */
export function placeInWindow(kept: KeptPlace, size: MoruSize, window: WindowSize): Point {
  return clampToWindow(
    {
      x: kept.side === 'left' ? kept.fromSide : window.width - kept.fromSide,
      y: kept.end === 'top' ? kept.fromEnd : window.height - kept.fromEnd,
    },
    size,
    window,
  );
}

export function clampToWindow(feet: Point, size: MoruSize, window: WindowSize): Point {
  const reach = feetReach(size, window);
  return {
    x: Math.round(Math.max(reach.left, Math.min(reach.right, feet.x))),
    y: Math.round(Math.max(reach.top, Math.min(reach.bottom, feet.y))),
  };
}

/** The box his feet may stand in while his body stays `WINDOW_GAP` inside the window. */
export function feetReach(size: MoruSize, window: WindowSize) {
  const body = MORU_BODY[size];
  return {
    left: body.width / 2 + WINDOW_GAP,
    right: window.width - body.width / 2 - WINDOW_GAP,
    top: body.height + WINDOW_GAP,
    bottom: window.height - WINDOW_GAP,
  };
}

const FROM_FOOT_ON_RAIL = 84;
const LARGE_ON_RAIL_X = 50;
const ROOM_ON_RAIL = 46;
const FROM_RIGHT = 32;
const ABOVE_MAP_LINE = 8;
const ABOVE_WINDOW_FOOT = 16;

export interface RailRoom {
  width: number;
  lastTileBottom: number;
  settingsTop: number;
}

/** Where he stands before anyone moves him. `onRail` is also when he carries the word for the talk. Constant time. */
export function firstPlace(
  size: MoruSize,
  window: WindowSize,
  rail: RailRoom | null,
  mapLineTop: number | null,
): { feet: Point; onRail: boolean } {
  if (rail && rail.settingsTop - rail.lastTileBottom >= ROOM_ON_RAIL) {
    const x = size === 128 ? LARGE_ON_RAIL_X : Math.round(rail.width / 2);
    return { feet: { x, y: window.height - FROM_FOOT_ON_RAIL }, onRail: true };
  }
  const y = mapLineTop === null ? window.height - ABOVE_WINDOW_FOOT : mapLineTop - ABOVE_MAP_LINE;
  return { feet: clampToWindow({ x: window.width - FROM_RIGHT, y }, size, window), onRail: false };
}
