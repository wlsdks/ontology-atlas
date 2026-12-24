import { sunk } from "../marks";
import type { FlatGraphTokens } from "../flat-graph-shapes";
import { DOT_ALPHA, type Disc, type Dot } from "../frame/state";
import { RING_DOT_PX } from "./agent-motion";
import type { AgentPlan, DiscTint } from "./agent-plan";

const TAIL_PX = 2;
const TAIL_ALPHA = 0.75;
const TAIL_STEPS = 6;
const UNKNOWN_DASH = [2, 2];
const NO_DASH: number[] = [];

/** One disc the agents' work colours: its own size and fill, with its core and its rim each in their own ink. */
export function paintTintedDisc(ctx: CanvasRenderingContext2D, d: Disc, tint: DiscTint, corePx: number, plain: boolean, tokens: FlatGraphTokens, ground: string): void {
  if (tint.size <= 0) return;
  const kept = 1 - d.hollow;
  ctx.beginPath();
  ctx.arc(d.x, d.y, d.r * tint.size, 0, Math.PI * 2);
  if (plain) {
    // A crowd shrank it to a dot, which has no rim to tell a change by: it takes the rim's ink whole.
    ctx.fillStyle = sunk(tint.rim, ground, tint.rimInk);
    ctx.fill();
    return;
  }
  ctx.globalAlpha = Math.min(1, tint.rimInk * 4) * kept;
  ctx.fillStyle = tokens.inks.discFill;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.lineWidth = tint.rimPx;
  ctx.strokeStyle = sunk(tint.rim, ground, tint.rimInk);
  ctx.setLineDash(d.state === "unknown" ? UNKNOWN_DASH : NO_DASH);
  ctx.stroke();
  ctx.setLineDash(NO_DASH);
  if (d.state === "unknown") return;
  ctx.beginPath();
  ctx.arc(d.x, d.y, corePx * tint.size, 0, Math.PI * 2);
  ctx.fillStyle = sunk(tint.core, ground, tint.coreInk);
  ctx.globalAlpha = kept;
  ctx.fill();
  ctx.globalAlpha = 1;
}

/** The element dots the agents' work colours, each whole. */
export function paintTintedDots(ctx: CanvasRenderingContext2D, marks: ReadonlyMap<Dot, { ink: string; share: number; size: number }>, ground: string): void {
  for (const [d, { ink, share, size }] of marks) {
    if (size <= 0) continue;
    ctx.globalAlpha = d.alpha + (1 - d.alpha) * share * Math.min(1, d.alpha / DOT_ALPHA);
    ctx.fillStyle = sunk(ink, ground, d.ink);
    ctx.beginPath();
    ctx.arc(d.x, d.y, d.r * size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** The circles round marks and the rings on their way, over every mark and under the person's own ring. */
export function paintAgentRings(ctx: CanvasRenderingContext2D, plan: AgentPlan): void {
  for (const { x, y, r, px, alpha, ink } of plan.circles) {
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = ink;
    ctx.lineWidth = px;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (const { x, y, tailX, tailY, alpha, ink } of plan.trips) {
    ctx.strokeStyle = ink;
    ctx.lineWidth = TAIL_PX;
    for (let k = 0; k < TAIL_STEPS; k += 1) {
      ctx.globalAlpha = (alpha * TAIL_ALPHA * (k + 0.5)) / TAIL_STEPS;
      ctx.beginPath();
      ctx.moveTo(tailX + ((x - tailX) * k) / TAIL_STEPS, tailY + ((y - tailY) * k) / TAIL_STEPS);
      ctx.lineTo(tailX + ((x - tailX) * (k + 1)) / TAIL_STEPS, tailY + ((y - tailY) * (k + 1)) / TAIL_STEPS);
      ctx.stroke();
    }
    ctx.globalAlpha = alpha;
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(x, y, RING_DOT_PX, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}
