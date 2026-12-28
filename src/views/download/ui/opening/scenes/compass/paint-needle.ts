import { clamp, mix } from '../../../../lib/scene/easing';
import { mixColor, RADIAN, ramp, type Rgb } from '../light';
import { DIAGONAL, HALF_WIDTH, TIP } from './dial';

type Point = readonly [x: number, y: number];

const IVORY: Rgb = [251, 238, 212];
const VIOLET: Rgb = [126, 136, 232];
const AMBER: Rgb = [255, 206, 120];
const SLIDING_LIGHT = [
  [0, 255, 214, 130, 0.85],
  [0.3, 246, 170, 60, 0.36],
  [0.62, 210, 120, 34, 0.13],
  [1, 120, 60, 14, 0],
] as const;

/** The needle's outline round the origin. */
export function needlePath(paint: CanvasRenderingContext2D, radius: number, wider = 1, longer = 1) {
  const [width, length] = [HALF_WIDTH * radius * wider, TIP * radius * longer];
  paint.beginPath();
  paint.moveTo(0, -length);
  paint.lineTo(width, 0);
  paint.lineTo(0, length);
  paint.lineTo(-width, 0);
  paint.closePath();
}

/**
 * The needle round the origin of an unturned drawing: two halves, two facets each. The lamps stay
 * where they are while it turns, so each facet brightens and dims.
 */
export function paintNeedle(paint: CanvasRenderingContext2D, radius: number, angle: number, burn: number, hush: number) {
  const [length, width] = [TIP * radius, HALF_WIDTH * radius];
  const [cos, sin] = [Math.cos(angle * RADIAN), Math.sin(angle * RADIAN)];
  const slant = Math.hypot(length, width);
  paint.save();
  paint.rotate(angle * RADIAN);

  for (const end of [-1, 1]) {
    for (const side of [1, -1]) {
      // Which way the facet looks, once the needle has turned.
      const [x, y] = [(side * length) / slant, (end * width) / slant];
      const [faceX, faceY] = [x * cos - y * sin, x * sin + y * cos];
      const roomLight = clamp(0.5 + 0.62 * (faceX * -0.55 + faceY * -0.83)) * (1 - 0.34 * hush);
      const breakLight = burn * clamp(0.18 + 0.8 * (faceX - faceY) * DIAGONAL);
      const corners: Point[] = [[0, end * length], [side * width, 0], [0, 0]];
      paintFacet(paint, corners, end < 0 ? IVORY : VIOLET, roomLight, end < 0 ? breakLight * 0.55 : 0);
    }
  }

  if (burn > 0) {
    // The light slides down it from the tip.
    paint.save();
    needlePath(paint, radius);
    paint.clip();
    paint.globalCompositeOperation = 'lighter';
    paint.fillStyle = ramp(paint.createLinearGradient(0, -length, 0, length * 0.75), burn, SLIDING_LIGHT);
    paint.fillRect(-width, -length, 2 * width, 2 * length);
    paint.restore();
  }

  paint.lineWidth = 0.9;
  strokeLine(paint, [[0, -length], [0, length]], '#fff', 0.5);
  const lit = burn > 0;
  strokeLine(paint, [[-width, 0], [0, -length], [width, 0]], lit ? '#ffecbe' : '#fff', lit ? mix(0.3, 0.95, burn) : 0.3);
  paint.restore();
}

function paintFacet(paint: CanvasRenderingContext2D, corners: readonly Point[], color: Rgb, roomLight: number, warmth: number) {
  const inRoom = color.map((part) => part * (0.5 + 0.56 * roomLight) + 20 * roomLight * roomLight) as unknown as Rgb;
  const inAmber = AMBER.map((part) => part * (0.35 + 0.85 * warmth)) as unknown as Rgb;
  paint.fillStyle = mixColor(inRoom, inAmber, clamp(warmth * 0.8));
  paint.beginPath();
  for (const [x, y] of corners) paint.lineTo(x, y);
  paint.closePath();
  paint.fill();
}

function strokeLine(paint: CanvasRenderingContext2D, points: readonly Point[], color: string, strength: number) {
  paint.strokeStyle = color;
  paint.globalAlpha = strength;
  paint.beginPath();
  for (const [x, y] of points) paint.lineTo(x, y);
  paint.stroke();
}
