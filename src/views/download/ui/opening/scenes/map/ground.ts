import { between, easeInOut } from '../../../../lib/scene/easing';
import { ramp, type LightStop } from '../light';
import { isInFront, newPoint, project, type Camera } from './camera';

const LINE_GAP = 80;
const LINES = { from: -900, to: 1400 };

const FAR_TO_NEAR: readonly LightStop[] = [
  [0, 255, 255, 255, 0],
  [1, 255, 255, 255, 1],
];
/** A ring of light that runs outwards over the ground as the map appears. */
const DAWN_RING: readonly LightStop[] = [
  [0, 179, 185, 255, 0],
  [0.75, 179, 185, 255, 1],
  [1, 179, 185, 255, 0],
];
const poolOf = (red: number, green: number, blue: number): readonly LightStop[] => [
  [0, red, green, blue, 1],
  [0.4, red, green, blue, 0.4],
  [1, red, green, blue, 0],
];
export const AGENT_POOL = poolOf(154, 162, 255);
export const ECLIPSE_POOL = poolOf(255, 196, 104);
export const LAMP_POOL = poolOf(179, 185, 255);

/** One light on the ground lines: which colour, where, how wide and how strong. */
export interface Pool {
  color: readonly LightStop[];
  x: number;
  y: number;
  radius: number;
  strength: number;
}

const from = newPoint();
const to = newPoint();

/** The lines of the ground, seen only where light falls on them. */
export function drawGround(paint: CanvasRenderingContext2D, camera: Camera, t: number, height: number, faint: number, pools: readonly Pool[]) {
  const line = (x1: number, y1: number, x2: number, y2: number) => {
    if (!isInFront(project(camera, x1, y1, 0, from)) || !isInFront(project(camera, x2, y2, 0, to))) return;
    paint.moveTo(from.x, from.y);
    paint.lineTo(to.x, to.y);
  };
  paint.beginPath();
  for (let at = LINES.from; at <= LINES.to; at += LINE_GAP) {
    line(at, -420, at, 1500);
    line(-1100, at, 1600, at);
  }
  paint.lineWidth = 1;
  paint.globalAlpha = 1;
  paint.strokeStyle = ramp(paint.createLinearGradient(0, height * 0.02, 0, height * 0.75), faint, FAR_TO_NEAR);
  paint.stroke();
  if (t < 1.25) {
    const { x, y } = project(camera, camera.targetX, camera.targetY, 0, from);
    const radius = 240 + 900 * easeInOut(between(t, 0, 1.2));
    paint.strokeStyle = ramp(paint.createRadialGradient(x, y, radius * 0.45, x, y, radius), 0.34 * (1 - between(t, 0.75, 1.25)), DAWN_RING);
    paint.stroke();
  }
  for (const { color, x, y, radius, strength } of pools) {
    if (strength <= 0.01) continue;
    paint.strokeStyle = ramp(paint.createRadialGradient(x, y, 0, x, y, radius), strength, color);
    paint.stroke();
  }
}
