import { mix } from '../../../../lib/scene/easing';
import { circle, drawGlow } from '../../../opening/scenes/map/glow';
import { project, type Camera, type Point } from './camera';
import { COPPER, GROUND, LILAC, type Glows } from './colors';
import { HALO, RING } from './layout';
import type { FocusLight, Lit } from './lighting';
import type { ShopMap } from './places';

/** One instant of the map, worked out once and read by everything that paints it. */
export interface Frame {
  readonly shop: ShopMap;
  readonly camera: Camera;
  /** How far the view has risen, 0..1. */
  readonly rise: number;
  readonly lights: readonly FocusLight[];
  /* By the place's index from here on. */
  readonly at: readonly (Point | null)[];
  /** How far a place shows: less at the stage's edge, and not at all under a word. */
  readonly seen: readonly number[];
  readonly lit: readonly Lit[];
}

const INK = { own: LILAC, user: COPPER } as const;
const inkOf = ({ as, share }: Lit) => (as && share > 0.3 ? `rgb(${INK[as]})` : null);

const GRID_STEP = 150;

export function drawGrid(paint: CanvasRenderingContext2D, camera: Camera) {
  const line = (fromX: number, fromY: number, toX: number, toY: number) => {
    const from = project(camera, fromX, fromY);
    const to = project(camera, toX, toY);
    if (!from || !to) return;
    paint.moveTo(from.x, from.y);
    paint.lineTo(to.x, to.y);
  };
  paint.globalAlpha = 0.045;
  paint.strokeStyle = '#e2e0d6';
  paint.lineWidth = 1;
  paint.beginPath();
  for (let step = -10; step <= 10; step += 1) {
    line(step * GRID_STEP - GRID_STEP, -900, step * GRID_STEP - GRID_STEP, 900);
    line(-1300, step * GRID_STEP, 1400, step * GRID_STEP);
  }
  paint.stroke();
  paint.globalAlpha = 1;
}

/** The soft light on the ground, on a small canvas of its own: it has no edge that would need more pixels. */
export function drawLight(paint: CanvasRenderingContext2D, glows: Glows, { shop, at, seen, lit, rise }: Frame) {
  paint.globalCompositeOperation = 'lighter';
  const flat = mix(0.62, 1, rise);
  for (const { index } of shop.domains) {
    const { x, y, k } = at[index]!;
    drawGlow(paint, glows.grey, x, y, 230 * k, 0.12 * seen[index]!, flat);
    const { as, share } = lit[index]!;
    if (as === 'own') drawGlow(paint, glows.lilac, x, y, mix(500, 420, rise) * k, share, flat);
    if (as === 'user') drawGlow(paint, glows.copper, x, y, 330 * k, 0.62 * share * seen[index]!, flat);
  }
  paint.globalCompositeOperation = 'source-over';
}

export function drawMarks(paint: CanvasRenderingContext2D, frame: Frame) {
  const { shop, at, seen, lit, rise } = frame;
  const resting = mix(0.62, 0.72, rise);
  for (const { index, parent, kind } of shop.places) {
    if (parent < 0) continue;
    const from = at[parent]!;
    const to = at[index]!;
    const shown = Math.min(seen[index]!, shop.places[parent]!.kind === 'domain' ? 1 : seen[parent]!);
    if (shown < 0.02) continue;
    const { share } = lit[index]!;
    paint.globalAlpha = mix(0.3 * resting, 0.55, share) * shown;
    paint.strokeStyle = inkOf(lit[index]!) ?? '#8e919b';
    paint.lineWidth = (kind === 'piece' ? 0.7 : 1.1) * to.k;
    paint.beginPath();
    paint.moveTo(from.x, from.y);
    paint.lineTo(to.x, to.y);
    paint.stroke();
  }
  for (const place of shop.places) {
    const point = at[place.index]!;
    const shown = seen[place.index]!;
    if (shown < 0.02) continue;
    const { as, share } = lit[place.index]!;
    const ink = inkOf(lit[place.index]!);
    if (place.kind === 'piece') {
      paint.globalAlpha = mix(0.5 * resting, 0.8, share) * shown;
      paint.fillStyle = ink ?? '#8d909b';
      circle(paint, point.x, point.y, 2.8 * point.k);
      paint.fill();
      continue;
    }
    const isDomain = place.kind === 'domain';
    drawDisc(paint, point, isDomain ? RING : 7.5, isDomain ? 2.7 : 1.6, ink ?? (isDomain ? '#a9acb5' : '#9c9fa9'), ink ?? '#82858e', mix(resting * (isDomain ? 1 : 0.8), 1, share) * shown);
    if (!isDomain || as !== 'own') continue;
    paint.globalAlpha = share;
    paint.strokeStyle = `rgb(${LILAC})`;
    paint.lineWidth = 2 * point.k;
    circle(paint, point.x, point.y, HALO * point.k);
    paint.stroke();
  }
  paint.globalAlpha = 1;
}

/** A ring and its core on a small plate of ground, so no line runs through a mark. */
function drawDisc(paint: CanvasRenderingContext2D, { x, y, k }: Point, radius: number, width: number, ring: string, core: string, strength: number) {
  paint.globalAlpha = strength;
  paint.fillStyle = GROUND;
  circle(paint, x, y, (radius + 1.5) * k);
  paint.fill();
  paint.strokeStyle = ring;
  paint.lineWidth = width * k;
  circle(paint, x, y, radius * k);
  paint.stroke();
  paint.fillStyle = core;
  circle(paint, x, y, radius * 0.58 * k);
  paint.fill();
}

interface Ends {
  readonly from: { readonly x: number; readonly y: number };
  readonly to: { readonly x: number; readonly y: number };
}

/** One use, from the part asked about to the part that uses it. `fades` lets go of the line before its end. */
export function drawUse(paint: CanvasRenderingContext2D, glows: Glows, { from, to }: Ends, reach: number, strength: number, fades: boolean) {
  if (reach <= 0 || strength <= 0) return;
  const x = mix(from.x, to.x, reach);
  const y = mix(from.y, to.y, reach);
  let ink: string | CanvasGradient = `rgb(${COPPER})`;
  if (fades) {
    ink = paint.createLinearGradient(from.x, from.y, to.x, to.y);
    ink.addColorStop(0.35, `rgba(${COPPER},1)`);
    ink.addColorStop(1, `rgba(${COPPER},0)`);
  }
  paint.strokeStyle = ink;
  paint.lineCap = 'round';
  for (const [width, alpha] of [[10, 0.1], [2.4, 0.95]] as const) {
    paint.globalAlpha = alpha * strength;
    paint.lineWidth = width;
    paint.beginPath();
    paint.moveTo(from.x, from.y);
    paint.lineTo(x, y);
    paint.stroke();
  }
  if (reach < 1 && !fades) {
    drawGlow(paint, glows.copper, x, y, 40, strength);
    paint.globalAlpha = strength;
    paint.fillStyle = '#fff';
    circle(paint, x, y, 3);
    paint.fill();
  }
  paint.globalAlpha = 1;
}

/** Strokes the lilac lines that tie the plates to the part they changed, and the task's plate to its card. */
export function drawTies(paint: CanvasRenderingContext2D, strength: number, trace: (paint: CanvasRenderingContext2D) => void) {
  if (strength <= 0) return;
  paint.globalAlpha = strength;
  paint.strokeStyle = `rgb(${LILAC})`;
  paint.lineWidth = 2.2;
  paint.beginPath();
  trace(paint);
  paint.stroke();
  paint.globalAlpha = 1;
}
