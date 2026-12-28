import { mix } from '../../../../lib/scene/easing';
import { mixColor, sprite, type LightStop, type Rgb } from '../../../opening/scenes/light';
import { circle, drawGlow } from '../../../opening/scenes/map/glow';
import { project, type Point } from '../map/camera';
import { GROUND, makeGlows } from '../map/colors';
import type { ShopMap } from '../map/places';
import type { Layout, Path } from './layout';
import type { PartLight } from './timeline';

/** What is painted on the floor between the terminals: the grid, the light, the shop's map and the lines to it. */

const WHITE: Rgb = [226, 224, 214];
export const HUES = { lilac: [154, 162, 255], amber: [244, 183, 49] } as const satisfies Record<PartLight['hue'], Rgb>;
/** How strongly the parts nobody touched are drawn. */
const RESTING = 0.62;
const FLAT = 0.62;
const LIT_FROM = 0.3;

const fading = ([red, green, blue]: Rgb): readonly LightStop[] => [
  [0, red, green, blue, 0.55],
  [0.12, red, green, blue, 0.33],
  [0.3, red, green, blue, 0.14],
  [0.6, red, green, blue, 0.04],
  [1, red, green, blue, 0],
];

export const makeFloorGlows = () => ({ ...makeGlows(), white: sprite(fading(WHITE)), amber: sprite(fading(HUES.amber)) });
type FloorGlows = ReturnType<typeof makeFloorGlows>;

export type Lights = Readonly<Record<string, PartLight>>;

/** One layout of the map: where every place stands, and which ones are left out. */
export interface Floor {
  readonly shop: ShopMap;
  readonly layout: Layout;
  readonly at: readonly (Point | null)[];
  /** By the place's index: it is cut off, or lies under a word or a line. */
  readonly hidden: readonly boolean[];
}

const inkOf = (light: PartLight | undefined): string => (light ? mixColor(WHITE, HUES[light.hue], light.turned) : '');

export function drawGrid(paint: CanvasRenderingContext2D, { layout: { camera } }: Floor, width: number, height: number) {
  const light = paint.createRadialGradient(width / 2, height * 0.83, 0, width / 2, height * 0.83, Math.max(width * 0.6, height * 0.5));
  light.addColorStop(0, `rgba(${WHITE.join(',')},.12)`);
  light.addColorStop(1, `rgba(${WHITE.join(',')},0)`);
  paint.strokeStyle = light;
  paint.lineWidth = 1;
  paint.beginPath();
  const line = (fromX: number, fromY: number, toX: number, toY: number) => {
    const from = project(camera, fromX, fromY);
    const to = project(camera, toX, toY);
    if (!from || !to) return;
    paint.moveTo(from.x, from.y);
    paint.lineTo(to.x, to.y);
  };
  for (let step = -1350; step <= 1350; step += 75) {
    line(step, -900, step, 1000);
    line(-1000, step, 1200, step);
  }
  paint.stroke();
}

export function drawLight(paint: CanvasRenderingContext2D, glows: FloorGlows, { shop, at, hidden }: Floor, lights: Lights) {
  /** A light brighter than its picture is laid twice. */
  const lay = (glow: HTMLCanvasElement, { x, y, k }: Point, radius: number, strength: number) => {
    for (let left = strength; left > 0; left -= 1) drawGlow(paint, glow, x, y, radius * k, left, FLAT);
  };
  paint.globalCompositeOperation = 'lighter';
  for (const { index, id } of shop.domains) {
    const point = at[index];
    if (!point || hidden[index]) continue;
    lay(glows.grey, point, 230, 0.11);
    const light = lights[id];
    if (!light) continue;
    const radius = mix(330, light.hue === 'lilac' ? 500 : 330, light.turned);
    lay(glows.white, point, radius, light.share * (1 - light.turned));
    lay(glows[light.hue], point, radius, light.share * light.turned);
  }
  paint.globalCompositeOperation = 'source-over';
  paint.globalAlpha = 1;
}

export function drawMarks(paint: CanvasRenderingContext2D, { shop, at, hidden, layout: { marks } }: Floor, lights: Lights) {
  const drawn = shop.places.flatMap((place) => {
    const point = at[place.index];
    if (!point || place.domain < 0 || hidden[place.index] || hidden[place.domain] || (place.parent >= 0 && hidden[place.parent])) return [];
    const light = lights[shop.places[place.domain]!.id];
    return [{ place, point, light, lit: light !== undefined && light.share > LIT_FROM ? inkOf(light) : null, share: light?.share ?? 0 }];
  });
  for (const { place, point, light, share } of drawn) {
    const parent = at[place.parent];
    if (!parent) continue;
    paint.strokeStyle = share > 0.01 ? inkOf(light) : '#8e919b';
    paint.globalAlpha = Math.min(1, mix(0.3 * RESTING, 0.6, share));
    paint.lineWidth = (place.kind === 'piece' ? 0.7 : 1.1) * point.k * marks;
    paint.beginPath();
    paint.moveTo(parent.x, parent.y);
    paint.lineTo(point.x, point.y);
    paint.stroke();
  }
  const disc = ({ x, y, k }: Point, radius: number, width: number, ring: string, core: string, strength: number) => {
    paint.globalAlpha = Math.min(1, strength);
    paint.fillStyle = GROUND;
    circle(paint, x, y, radius + 1.5 * k);
    paint.fill();
    paint.strokeStyle = ring;
    paint.lineWidth = width * k * marks;
    circle(paint, x, y, radius);
    paint.stroke();
    paint.fillStyle = core;
    circle(paint, x, y, radius * 0.58);
    paint.fill();
  };
  const largestLast = { piece: 0, concept: 1, domain: 2, project: 3 } as const;
  for (const { place, point, light, lit, share } of [...drawn].sort((a, b) => largestLast[a.place.kind] - largestLast[b.place.kind])) {
    if (place.kind === 'piece') {
      paint.globalAlpha = Math.min(1, mix(0.5 * RESTING, 0.9, share));
      paint.fillStyle = lit ?? '#8d909b';
      circle(paint, point.x, point.y, 2.8 * point.k * marks);
      paint.fill();
    } else if (place.kind === 'concept') {
      disc(point, 7.5 * point.k * marks, 1.6, lit ?? '#9c9fa9', lit ?? '#82858e', mix(0.8 * RESTING, 1, share));
    } else {
      disc(point, markRadius(point, marks), 2.7, lit ?? '#a9acb5', lit ?? '#82858e', mix(RESTING, 1, share));
      if (light?.hue !== 'lilac' || !light.turned) continue;
      paint.globalAlpha = light.turned;
      paint.strokeStyle = inkOf(light);
      paint.lineWidth = 2 * point.k * marks;
      circle(paint, point.x, point.y, markRadius(point, marks) * 1.53);
      paint.stroke();
    }
  }
  paint.globalAlpha = 1;
}

export const markRadius = ({ k }: Point, marks: number): number => 17 * k * marks;

const STEPS = 28;

/** A line from a terminal to the part its file belongs to, with a light at its head while it runs. */
export function drawWire(paint: CanvasRenderingContext2D, glows: FloorGlows, path: Path, reach: number, hue: PartLight['hue'] | 'white', turned: number, strength: number) {
  if (reach <= 0) return;
  const ink = hue === 'white' ? mixColor(WHITE, WHITE, 0) : mixColor(WHITE, HUES[hue], turned);
  paint.globalCompositeOperation = 'lighter';
  paint.lineCap = 'round';
  paint.strokeStyle = ink;
  paint.beginPath();
  for (let step = 0; step <= STEPS; step += 1) {
    const { x, y } = path((step / STEPS) * reach);
    if (step) paint.lineTo(x, y);
    else paint.moveTo(x, y);
  }
  for (const [width, share] of [[10, 0.1], [2.2, 0.95]] as const) {
    paint.lineWidth = width;
    paint.globalAlpha = share * strength;
    paint.stroke();
  }
  if (reach < 1) {
    const { x, y } = path(reach);
    const glow = hue === 'white' || turned < 0.5 ? glows.white : glows[hue];
    drawGlow(paint, glow, x, y, 46, 1);
    drawGlow(paint, glow, x, y, 46, 0.6);
    paint.globalAlpha = 1;
    paint.fillStyle = '#fff';
    circle(paint, x, y, 3.4);
    paint.fill();
  }
  paint.globalAlpha = 1;
  paint.globalCompositeOperation = 'source-over';
}
