import { MORU_BODY, type MoruSize, type Point, type WindowSize } from './body';

/** Where a person put him: the feet's distance to the nearer edge each way, so a corner stays a corner in any window. */
export interface KeptPlace {
  side: 'left' | 'right';
  fromSide: number;
  end: 'top' | 'bottom';
  fromEnd: number;
}

const WINDOW_GAP = 4;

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

/** He is put on the map and on the pages beside it each for itself. */
export type MoruPlace = 'map' | 'page';

/** The corner of a screen that is his while nobody has put him elsewhere. */
export interface MoruCorner {
  /** How far his right edge stands in from the window's. */
  right: number;
  /** The line his feet stand on; the largest of him hangs from the same height and stands lower. */
  line: number;
  /** The largest of him the screen has room for. */
  tallest?: MoruSize;
  /** Whose kept place counts here. A page's buttons come to stand after it is drawn, so a place on the map says nothing of one free there. */
  place: MoruPlace;
}

export type CornerSpot = Pick<MoruCorner, 'right' | 'line'>;

/** On the title bar's foot, at one place on every screen; the largest of him would stand over what starts under it. */
export const onTheTitleBar = (place: MoruPlace): MoruCorner => ({ right: 24, line: 44, tallest: 64, place });

/** The room the bar's end keeps for his body or, while he is off, his door: 24 from the edge and 12 from what the bar holds. */
export const ROOM_ON_THE_TITLE_BAR = { him: 88, hisDoor: 128 } as const;

/** Constant time. */
export function placeInCorner({ right, line }: CornerSpot, size: MoruSize, window: WindowSize): Point {
  const body = MORU_BODY[size];
  return clampToWindow({ x: window.width - right - body.width / 2, y: line + Math.max(0, body.height - MORU_BODY[64].height) }, size, window);
}

/** Dropped this near his corner he is back in it, and no place is kept. */
const NEAR_HIS_CORNER = 48;

export function placeOfDrop(feet: Point, corner: CornerSpot, size: MoruSize, window: WindowSize): KeptPlace | null {
  const his = placeInCorner(corner, size, window);
  return Math.hypot(feet.x - his.x, feet.y - his.y) <= NEAR_HIS_CORNER ? null : keepPlace(feet, window);
}
