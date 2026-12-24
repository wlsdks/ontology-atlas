import { fillTaper, strokeQuad } from "../frame/taper";
import { arrivalPlan, NEW_RELATION_PX, type Outline } from "./arrival-plan";

const GROWING_LINE_PX = 1.2;
const GONE_PX = 1.5;
const GONE_DASH = [2, 3];
const NO_DASH: number[] = [];

/** The lines to new concepts, the new relations and the outlines of removed ones, among the frame's own lines. */
export function paintArrivalLines(ctx: CanvasRenderingContext2D): void {
  ctx.lineWidth = GROWING_LINE_PX;
  for (const { from, to, alpha, ink } of arrivalPlan.lines) {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = ink;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  }
  for (const { path, reach, alpha, ink } of arrivalPlan.relations) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = ink;
    fillTaper(ctx, path, NEW_RELATION_PX, 0, reach, false);
  }
  ctx.lineWidth = GONE_PX;
  ctx.setLineDash(GONE_DASH);
  for (const { path, alpha, ink } of arrivalPlan.gone) {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = ink;
    strokeQuad(ctx, path, 0, 1);
  }
  ctx.setLineDash(NO_DASH);
  ctx.globalAlpha = 1;
}

/** Where removed concepts stood: a dashed circle, and the name struck through. */
export function paintOutlines(ctx: CanvasRenderingContext2D, namePadPx: number): void {
  for (const outline of arrivalPlan.outlines) paintOutline(ctx, outline, namePadPx);
  ctx.globalAlpha = 1;
}

function paintOutline(ctx: CanvasRenderingContext2D, { at, r, alpha, ink, name, nameInk }: Outline, namePadPx: number): void {
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = ink;
  ctx.lineWidth = GONE_PX;
  ctx.setLineDash(GONE_DASH);
  ctx.beginPath();
  ctx.arc(at.x, at.y, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash(NO_DASH);
  ctx.textBaseline = "middle";
  ctx.lineWidth = GROWING_LINE_PX;
  for (const { text, font, align, dx, dy, box } of name) {
    ctx.font = font;
    ctx.textAlign = align;
    ctx.globalAlpha = alpha * GONE_NAME_ALPHA;
    ctx.fillStyle = nameInk;
    ctx.fillText(text, at.x + dx, at.y + dy);
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.moveTo(at.x + box.minX + namePadPx, at.y + dy);
    ctx.lineTo(at.x + box.maxX - namePadPx, at.y + dy);
    ctx.stroke();
  }
}

/** A removed name reads as the drawing's grey (`#7d8b8a`) on the canvas ground. */
const GONE_NAME_ALPHA = 0.6;
