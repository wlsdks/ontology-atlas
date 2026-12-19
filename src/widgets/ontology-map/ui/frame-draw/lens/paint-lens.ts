import { FONT_WEIGHT } from "@/shared/ui/tokens/font-weight";
import type { Box, MeasureText } from "../../../dial/dial-shapes";
import { sunk } from "../../../flat-graph/marks";
import { font } from "../../../flat-graph/names/titles";
import { stepProgress, type MapLensView } from "./lens-view";

/** A drawn name as the lens reads it: the concept, its text box on screen, its font and ink. */
export interface LensName {
  id: string;
  /** The text's vertical middle, where the name's baseline sits. */
  y: number;
  box: Box;
  font: string;
  color: string;
  ink: number;
  halo: number;
}

/** A drawn concept mark: its centre and radius on screen. */
export interface LensDisc {
  id: string;
  x: number;
  y: number;
  r: number;
}

export interface LensPaintTokens {
  /** Warning amber: the rank marks. */
  warning: string;
  /** The halo every map name draws over the ground. */
  halo: string;
  ground: string;
  name: string;
  namePx: number;
  nameGapPx: number;
  nameHaloPx: number;
  fontFamily: string;
}

export interface LensPlanInput {
  view: MapLensView;
  ramp: number;
  now: number;
  reducedMotion: boolean;
  names: readonly LensName[];
  discs: readonly LensDisc[];
  measure: MeasureText;
  free: Box;
  obstacles?: readonly Box[];
  tokens: LensPaintTokens;
}

/**
 * A count drawn by its concept's name. While it steps, `from` leaves downward and `text` arrives
 * from above by `share`; at rest `share` is 1 and `from` is null.
 */
export interface LensCount {
  id: string;
  text: string;
  from: string | null;
  share: number;
  x: number;
  y: number;
  align: "left" | "right";
  font: string;
  color: string;
  alpha: number;
  halo: number;
  box: Box;
}

/** A rank 1 to 5: an amber disc with its figure, beside the concept's mark on the side its name does not take. */
export interface LensRank {
  id: string;
  rank: number;
  x: number;
  y: number;
  r: number;
  alpha: number;
  font: string;
}

export interface LensPlan {
  counts: LensCount[];
  ranks: LensRank[];
}

/** The rank disc's radius against the name size: a figure with a ring of ground around it. */
const RANK_RADIUS_PER_NAME_PX = 0.72;
/** How far a stepping figure travels, against its line height. */
const STEP_TRAVEL_PER_PX = 0.55;

function under(box: Box, obstacles: readonly Box[] | undefined): boolean {
  if (!obstacles) return false;
  for (const o of obstacles) if (box.minX < o.maxX && box.maxX > o.minX && box.minY < o.maxY && box.maxY > o.minY) return true;
  return false;
}

function inside(box: Box, free: Box): boolean {
  return box.minX >= free.minX && box.maxX <= free.maxX && box.minY >= free.minY && box.maxY <= free.maxY;
}

function fontPx(font: string, fallback: number): number {
  const match = /(\d+(?:\.\d+)?)px/.exec(font);
  return match ? Number(match[1]) : fallback;
}

/**
 * What the lens draws over this frame's names and marks: each counted concept's count beside its
 * drawn name, away from its mark, and the five ranked concepts' rank beside their mark. A ranked
 * concept whose name is not drawn at this zoom keeps its count beside its mark; an unranked one
 * shows its count once its name is drawn. Nothing is planned under chrome or outside the free map.
 * O(names + discs).
 */
export function planLensMarks(input: LensPlanInput): LensPlan {
  const { view, ramp, tokens } = input;
  const plan: LensPlan = { counts: [], ranks: [] };
  if (ramp <= 0.001 || view.marks.size === 0) return plan;
  const named = new Map<string, LensName>();
  for (const name of input.names) {
    if (view.marks.has(name.id) && name.ink > 0.001 && !named.has(name.id)) named.set(name.id, name);
  }
  const textOf = (id: string, count: number) => {
    const step = view.steps.get(id);
    if (!step) return { text: String(count), from: null, share: 1 };
    const share = stepProgress(step, input.now, input.reducedMotion);
    return share >= 1 ? { text: String(step.to), from: null, share: 1 } : { text: String(step.to), from: String(step.from), share };
  };
  const place = (id: string, count: number, anchorX: number, y: number, align: "left" | "right", font: string, color: string, alpha: number, halo: number) => {
    const { text, from, share } = textOf(id, count);
    const w = Math.max(input.measure(text, font), from === null ? 0 : input.measure(from, font));
    const px = fontPx(font, tokens.namePx);
    const box: Box = align === "left"
      ? { minX: anchorX, maxX: anchorX + w, minY: y - px / 2, maxY: y + px / 2 }
      : { minX: anchorX - w, maxX: anchorX, minY: y - px / 2, maxY: y + px / 2 };
    if (!inside(box, input.free) || under(box, input.obstacles)) return;
    plan.counts.push({ id, text, from, share, x: anchorX, y, align, font, color, alpha, halo, box });
  };
  const gap = tokens.nameGapPx;
  const rankR = tokens.namePx * RANK_RADIUS_PER_NAME_PX;
  const rankFont = font(FONT_WEIGHT.strong, tokens.namePx, tokens.fontFamily);
  for (const disc of input.discs) {
    const mark = view.marks.get(disc.id);
    if (!mark) continue;
    const name = named.get(disc.id);
    // The side the name leaves free: a name to the right of its mark puts the rank on the left.
    const nameLeft = name !== undefined && (name.box.minX + name.box.maxX) / 2 < disc.x;
    if (name) {
      if (mark.count > 0 || view.steps.has(disc.id)) {
        if (nameLeft) place(disc.id, mark.count, name.box.minX - gap, name.y, "right", name.font, name.color, ramp * name.ink, name.halo);
        else place(disc.id, mark.count, name.box.maxX + gap, name.y, "left", name.font, name.color, ramp * name.ink, name.halo);
      }
    } else if (mark.rank !== null && mark.count > 0) {
      place(disc.id, mark.count, disc.x + disc.r + gap, disc.y, "left", font(FONT_WEIGHT.emphasis, tokens.namePx, tokens.fontFamily), tokens.name, ramp, tokens.nameHaloPx);
    }
    if (mark.rank === null) continue;
    const x = nameLeft ? disc.x + disc.r + gap + rankR : disc.x - disc.r - gap - rankR;
    const box: Box = { minX: x - rankR, maxX: x + rankR, minY: disc.y - rankR, maxY: disc.y + rankR };
    if (!inside(box, input.free) || under(box, input.obstacles)) continue;
    plan.ranks.push({ id: disc.id, rank: mark.rank, x, y: disc.y, r: rankR, alpha: ramp, font: rankFont });
  }
  return plan;
}

function strokeAndFill(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, ink: string, alpha: number, ground: string, halo: string, haloPx: number): void {
  if (alpha <= 0.001) return;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = haloPx;
  ctx.strokeStyle = halo;
  ctx.strokeText(text, x, y);
  ctx.globalAlpha = 1;
  ctx.fillStyle = sunk(ink, ground, alpha);
  ctx.fillText(text, x, y);
}

/** Paints a lens plan over the drawn map: counts in their name's ink, ranks in warning amber. O(planned). */
export function paintLensMarks(ctx: CanvasRenderingContext2D, plan: LensPlan, tokens: LensPaintTokens): void {
  if (plan.counts.length === 0 && plan.ranks.length === 0) return;
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  for (const c of plan.counts) {
    ctx.font = c.font;
    ctx.textAlign = c.align;
    const travel = (c.box.maxY - c.box.minY) * STEP_TRAVEL_PER_PX;
    if (c.from !== null) strokeAndFill(ctx, c.from, c.x, c.y + travel * c.share, c.color, c.alpha * (1 - c.share), tokens.ground, tokens.halo, c.halo);
    strokeAndFill(ctx, c.text, c.x, c.y - travel * (1 - c.share), c.color, c.alpha * c.share, tokens.ground, tokens.halo, c.halo);
  }
  ctx.textAlign = "center";
  for (const r of plan.ranks) {
    ctx.globalAlpha = r.alpha;
    ctx.fillStyle = tokens.warning;
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = r.font;
    ctx.fillStyle = tokens.ground;
    ctx.fillText(String(r.rank), r.x, r.y);
  }
  ctx.restore();
}
