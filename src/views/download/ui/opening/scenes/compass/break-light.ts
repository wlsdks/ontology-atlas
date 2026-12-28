import { ramp } from '../light';
import { BREAK, centred, cutBreaks, DIAGONAL, LAMP, ringPath, TO_BREAK } from './dial';

/** The light that comes in through the break, as pictures a frame only places. */

const RIM = [
  [0, 250, 176, 70, 0.62],
  [0.2, 236, 146, 44, 0.44],
  [0.48, 190, 104, 28, 0.2],
  [1, 90, 45, 12, 0],
] as const;
const BEAM = [
  [0, 255, 238, 196, 1.5],
  [0.3, 255, 214, 136, 1.35],
  [0.55, 244, 172, 70, 1],
  [0.78, 214, 126, 38, 0.62],
  [1, 120, 62, 16, 0],
] as const;
const POOL = [
  [0, 236, 152, 56, 0.5],
  [0.12, 222, 140, 50, 0.4],
  [0.3, 201, 123, 43, 0.22],
  [0.55, 172, 100, 32, 0.08],
  [0.8, 143, 76, 22, 0.02],
  [1, 120, 58, 14, 0],
] as const;
const WEDGES = 26;
const BEAM_WIDTH = 4.4;

/** The ring as the light outside finds it: burning by the break, dying round the rim. */
export function drawBurningRim(radius: number, dpr: number): HTMLCanvasElement {
  const { canvas, paint } = centred(radius * 2.2, dpr);
  const lamp = LAMP * radius * DIAGONAL;
  ringPath(paint, radius);
  paint.fillStyle = ramp(paint.createRadialGradient(lamp, -lamp, radius * 0.5, lamp, -lamp, radius * 1.75), 1, RIM);
  paint.fill();
  cutBreaks(paint, radius);
  return canvas;
}

/** The blade of light: many thin wedges, so its edges soften the farther they fall from the break. */
export function drawBeam(radius: number, dpr: number): HTMLCanvasElement {
  const { canvas, paint } = centred(radius * BEAM_WIDTH, dpr);
  const lamp = radius * LAMP;
  const near = radius * (LAMP - 1);
  const far = radius * 4;
  paint.rotate(TO_BREAK);
  paint.fillStyle = ramp(paint.createRadialGradient(lamp, 0, 0, lamp, 0, radius * 3.3), 1 / WEDGES, BEAM);
  for (let wedge = 0; wedge < WEDGES; wedge += 1) {
    const half = Math.max(0.2, ((BREAK * radius) / 2) * 0.98 + (wedge / (WEDGES - 1) - 0.5) * 0.052 * radius);
    const spread = ((half * far) / near) * 0.42;
    paint.beginPath();
    paint.moveTo(lamp - near, half * 0.96);
    paint.lineTo(lamp - far, spread);
    paint.lineTo(lamp - far, -spread);
    paint.lineTo(lamp - near, -half * 0.96);
    paint.closePath();
    paint.fill();
  }
  return canvas;
}

/** The same blade where it falls on the dial, which it does more strongly. */
export function drawBlade(beam: HTMLCanvasElement, radius: number, dpr: number): HTMLCanvasElement {
  const { canvas, paint } = centred(radius * 2, dpr);
  const width = radius * BEAM_WIDTH;
  paint.globalCompositeOperation = 'lighter';
  for (const strength of [1, 0.4]) {
    paint.globalAlpha = strength;
    paint.drawImage(beam, -width / 2, -width / 2, width, width);
  }
  return canvas;
}

/** The glow in the air outside the break. */
export function drawPool(radius: number, dpr: number): HTMLCanvasElement {
  const width = radius * 4.4;
  const { canvas, paint } = centred(width, dpr);
  paint.fillStyle = ramp(paint.createRadialGradient(0, 0, 0, 0, 0, radius * 2.1), 1, POOL);
  paint.fillRect(-width / 2, -width / 2, width, width);
  return canvas;
}
