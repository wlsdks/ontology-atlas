import { clamp } from '../../../../lib/scene/easing';
import { drawGlow } from '../../../opening/scenes/map/glow';
import { project, type Camera, type Point } from './camera';
import { COPPER, LILAC, type Glows } from './colors';
import type { Frame } from './frame';

/** The light that lies on the ground, and the grid it makes visible. */

const FLAT = 0.72;
const GRID_STEP = 60;
const GRID = { left: -1300, right: 1300, near: -760, far: 900, lastRow: -780 } as const;

const onGround = (paint: CanvasRenderingContext2D, glow: HTMLCanvasElement, at: Point | null, radius: number, strength: number) => {
  if (at) drawGlow(paint, glow, at.x, at.y, radius * at.k, strength, FLAT);
};

export function drawGround(paint: CanvasRenderingContext2D, glows: Glows, frame: Frame) {
  const { camera, stage, shop, at, seen, back, lights } = frame;
  paint.globalCompositeOperation = 'lighter';
  for (const { index } of shop.domains) {
    onGround(paint, glows.grey, at[index]!, 215, (0.34 * frame.awake[index]! + 0.05) * (1 - 0.78 * back) * seen[index]!);
  }
  for (const { domain, own, strength, users } of lights) {
    onGround(paint, glows.lilac, at[domain]!, 420, 0.95 * own);
    for (const user of users) {
      const swell = Math.sin(Math.PI * clamp(user.arrived / 0.7));
      onGround(paint, glows.copper, at[user.domain]!, 270 + 90 * swell, 0.8 * user.lit * strength * seen[user.domain]!);
    }
  }

  traceGrid(paint, camera);
  paint.lineWidth = 1;
  paint.globalAlpha = 1;
  pool(paint, stage.width / 2, stage.height * 0.55, Math.max(stage.width * 0.52, 520), '255,255,255', 0.05);
  const poolAt = (place: number, radius: number, color: string, strength: number) => {
    const point = at[place];
    if (point) pool(paint, point.x, point.y, radius * point.k, color, strength);
  };
  for (const { domain, own, strength, users } of lights) {
    poolAt(domain, 330, LILAC, 0.42 * own);
    for (const user of users) poolAt(user.domain, 230, COPPER, 0.4 * user.lit * strength);
  }
  paint.globalCompositeOperation = 'source-over';
}

function traceGrid(paint: CanvasRenderingContext2D, camera: Camera) {
  const line = (fromX: number, fromY: number, toX: number, toY: number) => {
    const from = project(camera, fromX, fromY);
    const to = project(camera, toX, toY);
    if (!from || !to) return;
    paint.moveTo(from.x, from.y);
    paint.lineTo(to.x, to.y);
  };
  paint.beginPath();
  for (let x = -1200; x <= 1200; x += GRID_STEP) line(x, GRID.near, x, GRID.far);
  for (let y = GRID.lastRow; y <= GRID.far; y += GRID_STEP) line(GRID.left, y, GRID.right, y);
}

/** Lights the traced grid in a round pool, so its lines are seen only where light falls. */
function pool(paint: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string, strength: number) {
  if (strength < 0.01) return;
  const light = paint.createRadialGradient(x, y, 0, x, y, radius);
  light.addColorStop(0, `rgba(${color},${strength.toFixed(3)})`);
  light.addColorStop(1, `rgba(${color},0)`);
  paint.strokeStyle = light;
  paint.stroke();
}
