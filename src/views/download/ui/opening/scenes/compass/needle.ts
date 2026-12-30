import { between, clamp, smooth } from '../../../../lib/scene/easing';
import type { ScenePointer } from '../../../../lib/scene/scene';
import { RADIAN } from '../light';

/** Angles are in degrees clockwise from the top; times are in seconds. */

/** Where the ring is broken, which is where the needle comes to rest. */
export const BREAK_ANGLE = 45;
/** When the needle is pushed, and when it reaches the break for the first time. */
export const PUSHED = 0.35;
export const ARRIVED = 2.3;
/** When it lies still. */
export const STILL = 4;

const PUSH = 0.5;
/** Once round, and on to the break. */
const TRAVEL = 360 + BREAK_ANGLE;
const SPEED = TRAVEL / (ARRIVED - PUSHED - PUSH / 2);
const SWING_SPEED = 7.4;
const SWING_LOSS = 2.5;

/** One push; its speed then carries over into a swing about the break that dies away. */
export function needleAngle(t: number): number {
  if (t <= PUSHED) return 0;
  const since = t - PUSHED;
  if (since < PUSH) return (SPEED * since * since) / (2 * PUSH);
  if (t < ARRIVED) return SPEED * (since - PUSH / 2);
  const swinging = t - ARRIVED;
  const swing = (SPEED / SWING_SPEED) * 1.15 * Math.exp(-SWING_LOSS * swinging) * Math.sin(SWING_SPEED * swinging);
  return TRAVEL + swing * (1 - smooth(between(t, 3.6, STILL)));
}

/** How much of the ring the needle has passed: once round, it has passed all of it. */
export const passedAngle = (t: number): number => (t >= ARRIVED ? 360 : Math.min(360, needleAngle(t)));

/** How far a hand near the glass draws the needle out of the break. It pulls less from far away, and not at all from the middle. */
export function pullOf(pointer: ScenePointer | undefined, middle: { x: number; y: number }, radius: number): number {
  if (!pointer || Math.abs(pointer.k) <= 0.001) return 0;
  const [right, up] = [pointer.x - middle.x, middle.y - pointer.y];
  const aside = Math.atan2(right, up) - BREAK_ANGLE * RADIAN;
  const away = Math.hypot(right, up) / radius;
  return pointer.k * 17 * Math.sin(aside) * clamp(away / 0.3) * clamp(2.6 - away);
}
