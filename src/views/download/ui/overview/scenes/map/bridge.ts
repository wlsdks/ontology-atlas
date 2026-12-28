import { mix } from '../../../../lib/scene/easing';
import { circle, drawGlow } from '../../../opening/scenes/map/glow';
import { project, type Camera, type Point } from './camera';
import { COPPER, type Glows } from './colors';
import type { Place } from './places';

const STEPS = 44;
/** The line starts and ends clear of the two marks. */
const FROM = 0.055;
const TO = 0.945;

/** The light around the line, as wide and as strong as each pass lays it. */
const HALO = [
  [40, 0.026],
  [25, 0.036],
  [12, 0.05],
] as const;

type Path = (share: number, raised: boolean) => Point | null;

/** An arch between two marks that leans to one side, or its shadow on the ground below. */
function arch(camera: Camera, from: Place, to: Place): Path {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  const aside = Math.sign(dx || -1) * 0.13;
  return (share, raised) => {
    const bow = 4 * share * (1 - share);
    return project(camera, from.x + dx * share - dy * aside * bow, from.y + dy * share + dx * aside * bow, raised ? length * 0.2 * bow : 0);
  };
}

function trace(paint: CanvasRenderingContext2D, points: readonly Point[]) {
  paint.beginPath();
  points.forEach(({ x, y }, at) => (at ? paint.lineTo(x, y) : paint.moveTo(x, y)));
}

/**
 * Leaves the used domain thin and arrives broad at the one that uses it, as the app draws a use.
 * `reach` is how far it has come, 0..1.
 */
export function drawBridge(paint: CanvasRenderingContext2D, camera: Camera, glows: Glows, from: Place, to: Place, reach: number, strength: number) {
  if (reach <= 0 || strength <= 0) return;
  const at = arch(camera, from, to);
  const shares = Array.from({ length: STEPS + 1 }, (_, step) => mix(FROM, TO, (step / STEPS) * reach));
  const raised = shares.map((share) => at(share, true));
  const ground = shares.map((share) => at(share, false));
  const isSeen = (point: Point | null): point is Point => point !== null;
  if (!raised.every(isSeen) || !ground.every(isSeen)) return;
  const start = raised[0]!;
  const end = raised[STEPS]!;

  paint.globalAlpha = 0.42 * strength;
  paint.strokeStyle = '#000';
  paint.lineWidth = 4.5 * end.k;
  trace(paint, ground);
  paint.stroke();

  const run = paint.createLinearGradient(start.x, start.y, end.x + 0.1, end.y + 0.1);
  run.addColorStop(0, `rgba(${COPPER},.45)`);
  run.addColorStop(1, `rgb(${COPPER})`);
  paint.globalCompositeOperation = 'lighter';
  paint.strokeStyle = run;
  paint.lineCap = 'round';
  trace(paint, raised);
  for (const [width, alpha] of HALO) {
    paint.globalAlpha = alpha * strength;
    paint.lineWidth = width * end.k;
    paint.stroke();
  }
  paint.globalCompositeOperation = 'source-over';

  paint.globalAlpha = strength;
  paint.fillStyle = run;
  fillBroadening(paint, raised, shares);

  if (reach >= 1) return;
  paint.globalCompositeOperation = 'lighter';
  drawGlow(paint, glows.copper, end.x, end.y, 64 * end.k, strength);
  paint.globalCompositeOperation = 'source-over';
  paint.globalAlpha = strength;
  paint.fillStyle = '#fff1e6';
  circle(paint, end.x, end.y, 3.6 * end.k);
  paint.fill();
}

function fillBroadening(paint: CanvasRenderingContext2D, points: readonly Point[], shares: readonly number[]) {
  const edge = points.map((point, step) => {
    const next = points[Math.min(points.length - 1, step + 1)]!;
    const last = points[Math.max(0, step - 1)]!;
    const length = Math.hypot(next.x - last.x, next.y - last.y) || 1;
    const half = mix(0.55, 2.7, shares[step]!) * point.k;
    return { point, x: ((last.y - next.y) / length) * half, y: ((next.x - last.x) / length) * half };
  });
  paint.beginPath();
  for (const { point, x, y } of edge) paint.lineTo(point.x + x, point.y + y);
  for (const { point, x, y } of edge.reverse()) paint.lineTo(point.x - x, point.y - y);
  paint.fill();
}
