import { clamp, mix } from '../../../../lib/scene/easing';
import { RADIAN, ramp } from '../light';
import { BREAK, INNER, ringPath, TO_BREAK, TURN } from './dial';
import { ARRIVED, BREAK_ANGLE, PUSHED } from './needle';

/** The parts of the dial that follow the needle, each drawn round the origin. */

export interface Turning {
  /** Seconds into the play. */
  t: number;
  /** Where the needle points, and how much of the ring it has passed. */
  angle: number;
  passed: number;
  /** How far the room has quietened before the light comes in. */
  hush: number;
}

const TICKS = 120;
const TICK_ANGLE = 360 / TICKS;
const GLINT_SIZE = 0.42;
const GLINT = [
  [0, 255, 250, 236, 0.85],
  [0.35, 255, 240, 210, 0.28],
  [1, 255, 240, 210, 0],
] as const;

/** How bright the reflections are that run with the needle: they fade once it only swings. */
const reflection = (t: number) => (t < ARRIVED ? 1 : Math.exp(-(t - ARRIVED) * 1.6));

const direction = (angle: number) => [Math.sin(angle * RADIAN), -Math.cos(angle * RADIAN)] as const;

export function paintScale(paint: CanvasRenderingContext2D, radius: number, { t, angle, passed, hush }: Turning) {
  for (let tick = 0; tick < TICKS; tick += 1) {
    const at = tick * TICK_ANGLE;
    // None in the two breaks.
    if (Math.abs((at % 180) - BREAK_ANGLE) < 7) continue;
    const long = tick % 10 === 0;
    const isPassed = at <= passed;
    const behind = (((angle - at) % 360) + 360) % 360;
    const glint = t > PUSHED ? Math.exp(-Math.min(behind, 360 - behind) / 16) * reflection(t) : 0;
    const [right, down] = direction(at);
    const outer = radius * (INNER - 0.035);
    const inner = outer - radius * (long ? 0.055 : 0.03);
    paint.globalAlpha = clamp((isPassed ? 0.4 : 0.16) * (1 - 0.35 * hush) + 0.6 * glint);
    paint.strokeStyle = isPassed ? '#efe3c8' : '#c9cdd8';
    paint.lineWidth = long ? 1.5 : 1;
    paint.beginPath();
    paint.moveTo(right * outer, down * outer);
    paint.lineTo(right * inner, down * inner);
    paint.stroke();
  }
}

/** Clips to the part of the compass the needle has passed. */
export function clipToPassed(paint: CanvasRenderingContext2D, radius: number, passed: number) {
  if (passed >= 359.9) return;
  paint.beginPath();
  paint.moveTo(0, 0);
  paint.arc(0, 0, radius * 1.1, -TURN / 4, (passed - 90) * RADIAN);
  paint.closePath();
  paint.clip();
}

/** Light travels round the metal with both ends of the needle, and is gone once light fills the break. */
export function paintGlints(paint: CanvasRenderingContext2D, radius: number, { t, angle, hush }: Turning, burn: number) {
  if (t <= PUSHED) return;
  const size = radius * GLINT_SIZE;
  paint.save();
  ringPath(paint, radius);
  paint.clip();
  paint.globalCompositeOperation = 'lighter';
  for (const [end, strength] of [
    [0, 1],
    [180, 0.45],
  ] as const) {
    const [right, down] = direction(angle + end);
    const [x, y] = [right * radius * 0.93, down * radius * 0.93];
    paint.globalAlpha = strength * mix(0.22, 0.9, reflection(t)) * (1 - 0.7 * hush);
    paint.fillStyle = ramp(paint.createRadialGradient(x, y, 0, x, y, size), 1, GLINT);
    paint.fillRect(x - size, y - size, size * 2, size * 2);
  }
  paint.restore();

  // Where it meets a break there is no metal: take it off again.
  paint.save();
  paint.rotate(TO_BREAK);
  paint.fillStyle = '#0c0c0b';
  paint.globalAlpha = 1 - burn;
  for (const left of [radius * INNER, -radius * 1.004]) {
    paint.fillRect(left, (-BREAK * radius) / 2 + 0.6, radius * (1.004 - INNER), BREAK * radius - 1.2);
  }
  paint.restore();
}
