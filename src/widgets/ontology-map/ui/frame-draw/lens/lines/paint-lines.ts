import { FONT_WEIGHT } from "@/shared/ui/tokens/font-weight";
import type { Point } from "../../../../dial/dial-shapes";
import { sunk, type ArcPath } from "../../../../flat-graph/marks";
import { font } from "../../../../flat-graph/names/titles";
import type { LensPaintTokens } from "../paint-lens";
import type { DrawnLook } from "./line-look";
import { CASING_PX, NUMBER_EDGE_PX, STUB_DASH } from "./line-values";
import type { DrawnCurve, DrawnNumber, DrawnStub, LensLinePlan } from "./plan-lines";

export type LinePaintTokens = Pick<LensPaintTokens, "warning" | "ground" | "namePx" | "outlinePx" | "tagRadiusPx" | "fontFamily">;

/** How far a line runs into its filled head, so no seam shows between them. */
const HEAD_OVERLAP_PX = 0.5;
/** The share of its width by which a line stops short of an open head's tip, so the tip stays a point. */
const OPEN_HEAD_SHARE = 0.6;
const NO_DASH: number[] = [];

/**
 * Paints the lines over the drawn map: every line, then every arrowhead, then every number.
 * `cutNames` keeps the lines and heads out of the names' words. O(planned).
 */
export function paintLines(ctx: CanvasRenderingContext2D, { curves, stubs, numbers }: LensLinePlan, tokens: LinePaintTokens, cutNames: () => void): void {
  ctx.save();
  ctx.save();
  cutNames();
  ctx.lineCap = "butt";
  ctx.lineJoin = "round";
  for (const curve of curves) paintCurve(ctx, curve, tokens);
  for (const stub of stubs) paintDashes(ctx, stub, tokens);
  for (const { path, look, alpha, isWeak } of curves) paintHead(ctx, path.b, path.angle, look, isWeak, alpha, tokens);
  for (const { stub: { from, to }, look, alpha, isWeak } of stubs) if (isWeak) paintHead(ctx, to, Math.atan2(to.y - from.y, to.x - from.x), look, true, alpha, tokens);
  ctx.restore();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = tokens.outlinePx;
  ctx.font = font(FONT_WEIGHT.strong, tokens.namePx, tokens.fontFamily);
  for (const number of numbers) paintNumber(ctx, number, tokens);
  ctx.restore();
}

function strokeCurve(ctx: CanvasRenderingContext2D, { a, c }: ArcPath, end: Point): void {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.quadraticCurveTo(c.x, c.y, end.x, end.y);
  ctx.stroke();
}

function paintCurve(ctx: CanvasRenderingContext2D, { path, look, alpha, isWeak }: DrawnCurve, { warning, ground }: LinePaintTokens): void {
  const short = isWeak ? look.width * OPEN_HEAD_SHARE : look.headLength - HEAD_OVERLAP_PX;
  const end = { x: path.b.x - Math.cos(path.angle) * short, y: path.b.y - Math.sin(path.angle) * short };
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = ground;
  ctx.lineWidth = look.width + CASING_PX * 2;
  strokeCurve(ctx, path, end);
  ctx.strokeStyle = sunk(warning, ground, look.ink);
  ctx.lineWidth = look.width;
  strokeCurve(ctx, path, end);
}

function paintDashes(ctx: CanvasRenderingContext2D, { stub: { from, to }, look, alpha }: DrawnStub, { warning, ground }: LinePaintTokens): void {
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = sunk(warning, ground, look.ink);
  ctx.lineWidth = look.width;
  ctx.setLineDash(STUB_DASH);
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
  ctx.setLineDash(NO_DASH);
}

function paintHead(ctx: CanvasRenderingContext2D, tip: Point, angle: number, { width, headLength, headHalf, ink }: DrawnLook, isOpen: boolean, alpha: number, { warning, ground }: LinePaintTokens): void {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const baseX = tip.x - cos * headLength;
  const baseY = tip.y - sin * headLength;
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.moveTo(baseX - sin * headHalf, baseY + cos * headHalf);
  ctx.lineTo(tip.x, tip.y);
  ctx.lineTo(baseX + sin * headHalf, baseY - cos * headHalf);
  if (isOpen) {
    ctx.strokeStyle = sunk(warning, ground, ink);
    ctx.lineWidth = width;
    ctx.stroke();
    return;
  }
  ctx.closePath();
  ctx.fillStyle = sunk(warning, ground, ink);
  ctx.fill();
}

/** A chosen line's number fills with the ink as its figure turns to the ground. */
function paintNumber(ctx: CanvasRenderingContext2D, { box, figure, look: { ink, fill }, alpha }: DrawnNumber, { warning, ground, tagRadiusPx }: LinePaintTokens): void {
  const side = box.maxX - box.minX;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = ground;
  ctx.beginPath();
  ctx.roundRect(box.minX - NUMBER_EDGE_PX, box.minY - NUMBER_EDGE_PX, side + NUMBER_EDGE_PX * 2, side + NUMBER_EDGE_PX * 2, tagRadiusPx + NUMBER_EDGE_PX);
  ctx.fill();
  ctx.fillStyle = sunk(warning, ground, ink * fill);
  ctx.beginPath();
  ctx.roundRect(box.minX, box.minY, side, side, tagRadiusPx);
  ctx.fill();
  ctx.strokeStyle = sunk(warning, ground, ink);
  ctx.stroke();
  ctx.fillStyle = sunk(warning, ground, ink * (1 - fill));
  ctx.fillText(String(figure), (box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2);
}
