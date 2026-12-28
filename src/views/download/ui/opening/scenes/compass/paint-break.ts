import { mix } from '../../../../lib/scene/easing';
import { RADIAN, ramp } from '../light';
import { BREAK, INNER, TO_BREAK, TURN } from './dial';

const DOORWAY = [
  [0, 255, 240, 202, 0.95],
  [1, 255, 226, 160, 0.55],
] as const;
/** The light on the inside of the ring beside the far break: from, to in degrees, and how strong. */
const FAR_WALL = [
  [5.9, 10, 0.95],
  [10, 14, 0.6],
  [14, 18, 0.25],
] as const;

/** Turns the drawing to the break and narrows it across: the light opens like a door. */
export function openDoor(paint: CanvasRenderingContext2D, open: number) {
  paint.rotate(TO_BREAK);
  paint.scale(1, mix(0.12, 1, open));
}

/** Light standing in the break itself, and what of it leaves by the one opposite. Drawn round the origin. */
export function paintBreak(paint: CanvasRenderingContext2D, radius: number, beam: HTMLCanvasElement, beamWidth: number, burn: number, open: number) {
  const half = (BREAK * radius) / 2;
  const inner = radius * INNER;
  paint.save();
  paint.globalCompositeOperation = 'lighter';
  openDoor(paint, open);

  paint.globalAlpha = burn;
  paint.fillStyle = ramp(paint.createLinearGradient(inner, 0, radius * 1.05, 0), 1, DOORWAY);
  paint.fillRect(radius * (INNER - 0.012), -half + 1, radius * (1.012 - INNER), 2 * half - 2);
  paint.fillStyle = ramp(paint.createRadialGradient(radius * 0.94, 0, 0, radius * 0.94, 0, radius * 0.5), 0.7);
  paint.beginPath();
  paint.arc(radius * 0.94, 0, radius * 0.5, 0, TURN);
  paint.fill();

  paint.save();
  paint.beginPath();
  paint.moveTo(-radius * (INNER - 0.004), -half);
  paint.lineTo(-radius, -half);
  paint.lineTo(-radius * 2, -BREAK * radius * 0.86);
  paint.lineTo(-radius * 2, BREAK * radius * 0.86);
  paint.lineTo(-radius, half);
  paint.lineTo(-radius * (INNER - 0.004), half);
  paint.clip();
  paint.rotate(-TO_BREAK);
  paint.globalAlpha = 0.38 * burn;
  paint.drawImage(beam, -beamWidth / 2, -beamWidth / 2, beamWidth, beamWidth);
  paint.restore();

  // The far inside wall of the ring stops what the break lets through.
  paint.lineWidth = 2.2;
  paint.strokeStyle = '#ffce74';
  for (const side of [1, -1]) {
    for (const [from, to, strength] of FAR_WALL) {
      paint.globalAlpha = burn * strength;
      paint.beginPath();
      paint.arc(0, 0, inner, (180 - side * from) * RADIAN, (180 - side * to) * RADIAN, side > 0);
      paint.stroke();
    }
  }
  paint.lineWidth = 1.2;
  paint.strokeStyle = '#ffe2a0';
  paint.globalAlpha = burn * 0.5;
  for (const side of [1, -1]) {
    paint.beginPath();
    paint.moveTo(inner, side * half);
    paint.lineTo(radius * 0.994, side * half);
    paint.stroke();
  }
  paint.restore();
}
