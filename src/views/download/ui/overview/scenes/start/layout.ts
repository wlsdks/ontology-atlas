import { between, clamp, mix } from '../../../../lib/scene/easing';
import { project, type Camera, type Point } from '../map/camera';
import type { Place, ShopMap } from '../map/places';

/**
 * How the first screen stands: `wide` has two terminals behind the map and two before it, `flat` a
 * pair on each side of it, `tall` a pair over and a pair under it. The stylesheet picks one
 * (`--shape`) and gives each terminal its left edge and width; their heights are worked out here.
 */
export type Shape = 'wide' | 'flat' | 'tall';

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Span {
  readonly x: number;
  readonly width: number;
}

export interface Page {
  readonly shape: Shape;
  readonly width: number;
  readonly height: number;
  /** Where the headline ends, and where the last of the words ends. */
  readonly claim: number;
  readonly words: number;
  /** What stands under the picture: the map's name, and the caption with its control. */
  readonly foot: number;
}

/** A terminal's letters and rows, and the size of its question or its report. */
export interface Letters {
  readonly size: number;
  readonly row: number;
}

export interface Layout {
  readonly boxes: { readonly free: Box; readonly phone: Box; readonly stock: Box; readonly refund: Box };
  readonly front: Letters;
  readonly back: Letters;
  readonly camera: Camera;
  /** The marks' size over the map's own scale: a small map keeps marks that can be seen. */
  readonly marks: number;
  /** Few rows fit, so the report says only what was left out. */
  readonly isShort: boolean;
}

/** A terminal's head, and what its rows leave free above and below. */
const HEAD = 44;
const ROOM = 12;
const terminalHeight = (rows: number, { row }: Letters) => HEAD + ROOM + rows * row;

const letters = (size: number): Letters => ({ size, row: Math.round(size * 1.65) });

/** The floor seen from in front: `flat` presses its depth together, which a real tilt alone would not. */
function floorCamera({ x, y, scale, tilt, turn, flat }: { x: number; y: number; scale: number; tilt: number; turn: number; flat: number }): Camera {
  return {
    scale,
    slim: 0,
    lens: 1500 * scale,
    // The camera looks at Payments, where the two tasks meet.
    x: -352.1,
    y: -15.9,
    far: 1500,
    centreX: x,
    centreY: y,
    tiltSin: Math.sin(tilt) * flat,
    tiltCos: Math.cos(tilt),
    turnSin: Math.sin(turn),
    turnCos: Math.cos(turn),
  };
}

export function layoutOf(page: Page, spans: Readonly<Record<keyof Layout['boxes'], Span>>, shop: ShopMap): Layout {
  const { shape, width, height, claim, words } = page;
  const foot = height - page.foot;
  const at = ({ x, width: wide }: Span, y: number, tall: number): Box => ({ x, y: Math.round(y), width: wide, height: Math.round(tall) });

  if (shape === 'wide') {
    const roomy = between(height, 860, 1080);
    const size = clamp((width / 1728) * 13.5, 13, 14.5);
    const [back, front] = [letters(size), letters(size + 1.5)];
    const backTop = words + mix(14, 24, roomy);
    const frontTop = claim + mix(8, 18, roomy);
    const backHeight = terminalHeight(height < 1000 ? 4 : 6, back);
    const frontHeight = (foot - frontTop) * mix(0.67, 0.715, roomy);
    const phone = at(spans.phone, backTop, backHeight);
    const free = at(spans.free, frontTop, frontHeight);
    const [backEnds, frontEnds] = [phone.y + phone.height, free.y + free.height];
    const scale = clamp(Math.min(width / 1728, height / 1085), 0.78, 1.16);
    const seat = { x: phone.x + phone.width * 0.03, scale: 1.27 * scale, tilt: 0.86, turn: 0.66, flat: 0.55 };
    const y = frontEnds + (foot - frontEnds) * 0.36;
    // Orders lies furthest back: the camera goes down until its name stands clear of the terminal over it.
    const order = shop.find('order');
    const orderY = project(floorCamera({ ...seat, y }), order.x, order.y)!.y;
    const down = clamp(backEnds + 66 * scale - orderY, 0, Math.max(0, foot - 94 * scale - y));
    return {
      boxes: { free, phone, stock: at(spans.stock, backTop, backHeight), refund: at(spans.refund, frontTop, frontHeight) },
      front,
      back,
      camera: floorCamera({ ...seat, y: y + down }),
      marks: 1,
      isShort: height < 1000,
    };
  }

  const small = letters(13);
  if (shape === 'flat') {
    const top = words + 10;
    const room = foot - 8 - top - 12;
    const upper = terminalHeight(clamp(Math.floor((room * 0.36 - HEAD - ROOM) / small.row), 3, 7), small);
    const middle = spans.free.x + spans.free.width;
    const gap = spans.refund.x - middle;
    // As wide as the gap lets the four parts stand, and no taller than leaves Orders under the words.
    const scale = clamp(Math.min(gap / 800, (room * 0.5 - 44) / 330), 0.36, 0.62);
    return {
      boxes: {
        phone: at(spans.phone, top, upper),
        stock: at(spans.stock, top, upper),
        free: at(spans.free, top + upper + 12, room - upper),
        refund: at(spans.refund, top + upper + 12, room - upper),
      },
      front: small,
      back: small,
      camera: floorCamera({ x: middle + gap * 0.15, y: top + room * 0.5, scale, tilt: 1.2, turn: 0.45, flat: 1 }),
      marks: 1.5,
      isShort: true,
    };
  }

  const [upper, lower] = [terminalHeight(4, small), 258];
  const top = words + 20;
  const under = foot - 8 - lower;
  // More words over the picture leave the map a smaller gap, and it keeps clear of both pairs.
  const fits = clamp((under - top - upper) / 316, 0.8, 1);
  return {
    boxes: { phone: at(spans.phone, top, upper), stock: at(spans.stock, top, upper), free: at(spans.free, under, lower), refund: at(spans.refund, under, lower) },
    front: small,
    back: small,
    camera: floorCamera({ x: Math.max(118, width * 0.144), y: mix(top + upper, under, 0.5), scale: 0.86 * clamp(width / 820, 1, 1.35) * fits, tilt: 0.86, turn: 0.3, flat: 0.74 }),
    marks: 1,
    isShort: true,
  };
}

/** Whether a terminal, the words or the page's edge would cut a part of the map nobody touched: then it is not drawn. */
export function isCut({ x, y }: Place, { boxes, camera }: Layout, { shape, width, height }: Page): boolean {
  const point = project(camera, x, y);
  // Between two pairs of terminals there is room for the names of the touched parts only.
  if (!point || shape === 'flat') return true;
  const reach = 70 * point.k;
  const isUnder = (box: Box) => point.x > box.x - reach * 0.6 && point.x < box.x + box.width + reach * 0.6 && point.y > box.y - reach && point.y < box.y + box.height + reach * 0.6;
  return point.y > height - 60 || point.x < reach || point.x > width - reach || Object.values(boxes).some(isUnder);
}

export type Path = (share: number) => Pick<Point, 'x' | 'y'>;

/** A line that leaves a terminal straight and arrives straight, down or across. */
export function curve(from: { x: number; y: number }, to: { x: number; y: number }, way: 'down' | 'across' = 'down', bend = 0.5): Path {
  const [dx, dy] = way === 'down' ? [0, (to.y - from.y) * bend] : [(to.x - from.x) * bend, 0];
  return (share) => {
    const rest = 1 - share;
    const [a, b, c, d] = [rest ** 3, 3 * rest * rest * share, 3 * rest * share * share, share ** 3];
    return { x: a * from.x + b * (from.x + dx) + c * (to.x - dx) + d * to.x, y: a * from.y + b * (from.y + dy) + c * (to.y - dy) + d * to.y };
  };
}
