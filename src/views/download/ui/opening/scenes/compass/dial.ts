import { context, offscreen, RADIAN } from '../light';
import { BREAK_ANGLE } from './needle';

/** The compass's measures, as shares of its radius. */
export const INNER = 0.853;
export const BREAK = 0.17;
export const TIP = 0.77;
export const HALF_WIDTH = 0.17;
/** How far from the middle the light outside the break stands. */
export const LAMP = 1.62;
/** A step along the break's direction, sideways and up. */
export const DIAGONAL = 0.7071;

export const TURN = Math.PI * 2;
/** Turns a drawing so that its x axis runs out through the break. */
export const TO_BREAK = (BREAK_ANGLE - 90) * RADIAN;

/** A square picture of `width` page pixels whose origin is its middle. */
export function centred(width: number, dpr: number) {
  const canvas = offscreen(width * dpr, width * dpr);
  const paint = context(canvas);
  paint.setTransform(dpr, 0, 0, dpr, canvas.width / 2, canvas.width / 2);
  return { canvas, paint };
}

/** The path of the whole ring round the origin. */
export function ringPath(paint: CanvasRenderingContext2D, radius: number) {
  paint.beginPath();
  paint.arc(0, 0, radius, 0, TURN);
  paint.closePath();
  paint.moveTo(radius * INNER, 0);
  paint.arc(0, 0, radius * INNER, 0, TURN, true);
  paint.closePath();
}

/** Takes the metal out of the break, and out of the one opposite it. */
export function cutBreaks(paint: CanvasRenderingContext2D, radius: number) {
  paint.save();
  paint.globalCompositeOperation = 'destination-out';
  paint.globalAlpha = 1;
  paint.fillStyle = '#000';
  paint.rotate(TO_BREAK);
  paint.fillRect(-radius * 1.2, (-BREAK * radius) / 2, radius * 2.4, BREAK * radius);
  paint.restore();
}
