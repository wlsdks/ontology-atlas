import type { ArcPath } from "../marks";

const TAPER_STEPS = 18;
const TAPER_TIP_PX = 0.35;

/**
 * Fills a quadratic as a taper: `width` across at its start, a point at its end, so direction
 * reads without an arrowhead or a second hue.
 */
export function fillTaper(ctx: CanvasRenderingContext2D, path: ArcPath, width: number, t0: number, t1: number, roundStart: boolean): void {
  const { a, c, b } = path;
  ctx.beginPath();
  for (let side = 1; side >= -1; side -= 2) {
    for (let k = 0; k <= TAPER_STEPS; k += 1) {
      const t = t0 + (side === 1 ? k / TAPER_STEPS : 1 - k / TAPER_STEPS) * (t1 - t0);
      const u = 1 - t;
      const x = u * u * a.x + 2 * u * t * c.x + t * t * b.x;
      const y = u * u * a.y + 2 * u * t * c.y + t * t * b.y;
      const tx = u * (c.x - a.x) + t * (b.x - c.x);
      const ty = u * (c.y - a.y) + t * (b.y - c.y);
      const length = Math.hypot(tx, ty) || 1;
      const half = side * ((width / 2) * u + TAPER_TIP_PX * t);
      if (side === 1 && k === 0) ctx.moveTo(x - (ty / length) * half, y + (tx / length) * half);
      else ctx.lineTo(x - (ty / length) * half, y + (tx / length) * half);
      if (roundStart && side === -1 && k === TAPER_STEPS) {
        // Back round the start: from the far side's edge, behind the start point, to the near side's.
        const heading = Math.atan2(ty, tx);
        ctx.arc(x, y, Math.abs(half), heading - Math.PI / 2, heading + Math.PI / 2, true);
      }
    }
  }
  ctx.closePath();
  ctx.fill();
}

/** Strokes the first `reach` of a quadratic: its own sub-curve, so a drawing line keeps its final bow. */
export function strokeQuad(ctx: CanvasRenderingContext2D, path: ArcPath, offset: number, reach: number): void {
  const { a, c, b } = path;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  const ox = (-dy / length) * offset;
  const oy = (dx / length) * offset;
  const u = 1 - reach;
  const cx = a.x + (c.x - a.x) * reach;
  const cy = a.y + (c.y - a.y) * reach;
  const ex = u * u * a.x + 2 * u * reach * c.x + reach * reach * b.x;
  const ey = u * u * a.y + 2 * u * reach * c.y + reach * reach * b.y;
  ctx.beginPath();
  ctx.moveTo(a.x + ox, a.y + oy);
  ctx.quadraticCurveTo(cx + ox, cy + oy, ex + ox, ey + oy);
  ctx.stroke();
}
