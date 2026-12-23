import { FONT_WEIGHT } from "@/shared/ui/tokens/font-weight";
import type { Box, MeasureText } from "../../../dial/dial-shapes";
import { sunk } from "../../../flat-graph/marks";
import { rankTagBox, rankTagHalf, rankTagSpots, type TagSpot } from "./rank-tag";
import { segmentCrossesBox } from "../../../flat-graph/names/lit-lines";
import { font, tabularPieces } from "../../../flat-graph/names/titles";
import { stepProgress, type MapLensView } from "./lens-view";

/**
 * A drawn name as the lens reads it: the concept, its text box on screen, its font and ink, and the
 * room it kept after its text for the count (`tail`: the count's left edge on screen and its font).
 */
export interface LensName {
  id: string;
  /** The text's vertical middle, where the name's baseline sits. */
  y: number;
  box: Box;
  font: string;
  color: string;
  ink: number;
  halo: number;
  tail: { x: number; font: string } | null;
}

/** A drawn concept mark: its centre and radius on screen, a ring around it included. */
export interface LensDisc {
  id: string;
  x: number;
  y: number;
  r: number;
}

export interface LensPaintTokens {
  /** Warning amber: the rank tags. */
  warning: string;
  /** The ink of the map's selection ring. */
  selection: string;
  /** The halo every map name draws over the ground. */
  halo: string;
  ground: string;
  name: string;
  namePx: number;
  nameGapPx: number;
  nameHaloPx: number;
  namePadPx: number;
  /** The share of a name's ink its count takes: the census tone, quieter than the name. */
  countInk: number;
  /** The stroke a mark's outline takes (the selection ring's). */
  outlinePx: number;
  /** The corner of a micro tag (`--radius-micro`). */
  tagRadiusPx: number;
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
  /** Every name, mark and dot this frame drew: a rank tag stands only where it touches none of them. */
  occupied?: { labels: readonly (Box & { nodeId: string })[]; discs: readonly LensDisc[] };
  /** The ring round the concept the lens selected, as the map rings its selection; null for none. */
  selection?: { x: number; y: number; r: number } | null;
}

/**
 * A count drawn right after its concept's name, in tabular figures. While it steps, `from` leaves
 * downward and `text` arrives from above by `share`; at rest `share` is 1 and `from` is null.
 */
export interface LensCount {
  id: string;
  text: string;
  from: string | null;
  share: number;
  /** The figures' left edge: a count always reads after the name. */
  x: number;
  y: number;
  font: string;
  color: string;
  alpha: number;
  halo: number;
  box: Box;
}

/** A rank 1 to 5: a square tag outlined in warning amber with its figure, on the mark's side away from its name. */
export interface LensRank {
  id: string;
  rank: number;
  x: number;
  y: number;
  /** Half the tag's side. */
  half: number;
  alpha: number;
  font: string;
}

export interface LensPlan {
  counts: LensCount[];
  ranks: LensRank[];
  /** Each rank's tag box, in `ranks` order: the names of the next frame give way to them. */
  tagBoxes: Box[];
  ring: { x: number; y: number; r: number; alpha: number } | null;
}
/** How far a stepping figure travels, against its line height. */
const STEP_TRAVEL_PER_PX = 0.55;

function overlaps(a: Box, b: Box): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;
}

function under(box: Box, obstacles: readonly Box[] | undefined): boolean {
  if (!obstacles) return false;
  for (const o of obstacles) if (box.minX < o.maxX && box.maxX > o.minX && box.minY < o.maxY && box.maxY > o.minY) return true;
  return false;
}

function inside(box: Box, free: Box): boolean {
  return box.minX >= free.minX && box.maxX <= free.maxX && box.minY >= free.minY && box.maxY <= free.maxY;
}

/**
 * Whether a tag at `box` would touch another concept's mark or dot, or another concept's name would
 * touch it or cross the line from it to the centre of its own `mark`. O(names + marks).
 */
function crowds(box: Box, mark: LensDisc, occupied: LensPlanInput["occupied"]): boolean {
  if (!occupied) return false;
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  for (const l of occupied.labels) if (l.nodeId !== mark.id && (overlaps(box, l) || segmentCrossesBox(mark.x, mark.y, cx, cy, l))) return true;
  for (const d of occupied.discs) if (d.id !== mark.id && touches(box, d)) return true;
  return false;
}

function touches(box: Box, d: LensDisc): boolean {
  const nx = Math.min(box.maxX, Math.max(box.minX, d.x));
  const ny = Math.min(box.maxY, Math.max(box.minY, d.y));
  return Math.hypot(d.x - nx, d.y - ny) < d.r;
}

/** Steps a tag may take out from its mark before it stands where the last step put it. */
const MAX_TAG_STEPS = 8;

/**
 * A tag on its own mark, stepped out a tag's side at a time toward `away` (the side away from its
 * name) while it covers another tag. O(steps × tags).
 */
function onMark(disc: LensDisc, away: TagSpot, half: number, tags: readonly Box[]): Box {
  const length = Math.hypot(away.x, away.y) || 1;
  const step = 2 * half + 1;
  let box = rankTagBox({ x: 0, y: 0 }, half, disc.x, disc.y);
  for (let k = 1; k <= MAX_TAG_STEPS && tags.some((t) => overlaps(box, t)); k += 1) {
    box = rankTagBox({ x: (away.x / length) * step * k, y: (away.y / length) * step * k }, half, disc.x, disc.y);
  }
  return box;
}

function fontPx(f: string, fallback: number): number {
  const match = /(\d+(?:\.\d+)?)px/.exec(f);
  return match ? Number(match[1]) : fallback;
}

/**
 * What the lens draws over this frame's names and marks: each counted concept's count right after its
 * name, in the room the name kept for it, and the ranked concepts' tag on the side of the mark the name
 * does not take (left of the mark when the name is to the right, above when it is below). A ranked
 * concept whose name is not drawn (under chrome) keeps its count after its mark. Nothing is planned
 * under chrome or outside the free map. O(names + discs).
 */
export function planLensMarks(input: LensPlanInput): LensPlan {
  const { view, ramp, tokens } = input;
  const plan: LensPlan = { counts: [], ranks: [], tagBoxes: [], ring: null };
  if (ramp <= 0.001 || view.marks.size === 0) return plan;
  const ring = input.selection;
  if (ring) {
    const box: Box = { minX: ring.x - ring.r, maxX: ring.x + ring.r, minY: ring.y - ring.r, maxY: ring.y + ring.r };
    if (inside(box, input.free) && !under(box, input.obstacles)) plan.ring = { ...ring, alpha: ramp };
  }
  const named = new Map<string, LensName>();
  for (const name of input.names) {
    if (view.marks.has(name.id) && name.ink > 0.001 && !named.has(name.id)) named.set(name.id, name);
  }
  const place = (id: string, count: number, x: number, y: number, f: string, color: string, alpha: number, halo: number) => {
    const step = view.steps.get(id);
    const share = step ? stepProgress(step, input.now, input.reducedMotion) : 1;
    const text = String(step ? step.to : count);
    const from = step && share < 1 ? String(step.from) : null;
    const w = Math.max(tabularPieces(text, f, input.measure).width, from === null ? 0 : tabularPieces(from, f, input.measure).width);
    const px = fontPx(f, tokens.namePx);
    const box: Box = { minX: x, maxX: x + w, minY: y - px / 2, maxY: y + px / 2 };
    if (!inside(box, input.free) || under(box, input.obstacles)) return;
    plan.counts.push({ id, text, from, share, x, y, font: f, color, alpha, halo, box });
  };
  const gap = tokens.nameGapPx;
  const half = rankTagHalf(tokens.namePx);
  const rankFont = font(FONT_WEIGHT.strong, tokens.namePx, tokens.fontFamily);
  const ranked: { disc: LensDisc; rank: number; name: LensName | undefined }[] = [];
  for (const disc of input.discs) {
    const mark = view.marks.get(disc.id);
    if (!mark) continue;
    const counted = mark.count > 0 || view.steps.has(disc.id);
    const name = named.get(disc.id);
    if (name && counted) {
      const x = name.tail?.x ?? name.box.maxX - tokens.namePadPx + gap / 2;
      place(disc.id, mark.count, x, name.y, name.tail?.font ?? name.font, name.color, ramp * name.ink * tokens.countInk, name.halo);
    } else if (!name && mark.rank !== null && counted) {
      place(disc.id, mark.count, disc.x + disc.r + gap, disc.y, font(FONT_WEIGHT.signature, tokens.namePx, tokens.fontFamily), tokens.name, ramp * tokens.countInk, tokens.nameHaloPx);
    }
    if (mark.rank !== null && !mark.level) ranked.push({ disc, rank: mark.rank, name });
  }
  // Rank order, so the first rank takes its place before a lower one beside it.
  ranked.sort((x, y) => x.rank - y.rank);
  const tags = plan.tagBoxes;
  for (const { disc, rank, name } of ranked) {
    // A rank is never dropped: the list and the 1 to 5 keys point at it. Away from the name
    // (`rankTagSpots`): the first place clear of every other name, tag, mark and dot, with no other
    // name between it and its own mark. With none, the tag stands on its own mark, stepping out on the
    // side away from its name while it would cover another tag. Names below a tag give way to it in
    // the next frame (`lensTagBoxes`). Only a mark off the free map or under chrome draws no tag.
    const centre = rankTagBox({ x: 0, y: 0 }, 0, disc.x, disc.y);
    if (!inside(centre, input.free) || under(centre, input.obstacles)) continue;
    const lean = name ? { x: (name.box.minX + name.box.maxX) / 2 - disc.x, y: (name.box.minY + name.box.maxY) / 2 - disc.y } : null;
    const spots = rankTagSpots(lean, disc.r + gap + half);
    let box: Box | null = null;
    for (const spot of spots) {
      const b = rankTagBox(spot, half, disc.x, disc.y);
      if (inside(b, input.free) && !under(b, input.obstacles) && !(name && overlaps(b, name.box)) && !tags.some((t) => overlaps(b, t)) && !crowds(b, disc, input.occupied)) {
        box = b;
        break;
      }
    }
    if (box === null) box = onMark(disc, spots[0]!, half, tags);
    tags.push(box);
    plan.ranks.push({ id: disc.id, rank, x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2, half, alpha: ramp, font: rankFont });
  }
  return plan;
}

function figures(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, f: string, measure: MeasureText, ink: string, alpha: number, ground: string, halo: string, haloPx: number): void {
  if (alpha <= 0.001) return;
  const { pieces } = tabularPieces(text, f, measure);
  ctx.globalAlpha = alpha;
  ctx.lineWidth = haloPx;
  ctx.strokeStyle = halo;
  for (const p of pieces) ctx.strokeText(p.text, x + p.dx, y);
  ctx.globalAlpha = 1;
  ctx.fillStyle = sunk(ink, ground, alpha);
  for (const p of pieces) ctx.fillText(p.text, x + p.dx, y);
}

/** Paints a lens plan over the drawn map: counts in their name's quieter tone, ranks as amber-outlined tags. O(planned). */
export function paintLensMarks(ctx: CanvasRenderingContext2D, plan: LensPlan, tokens: LensPaintTokens, measure: MeasureText): void {
  if (plan.counts.length === 0 && plan.ranks.length === 0 && plan.ring === null) return;
  ctx.save();
  if (plan.ring) {
    ctx.globalAlpha = plan.ring.alpha;
    ctx.strokeStyle = tokens.selection;
    ctx.lineWidth = tokens.outlinePx;
    ctx.beginPath();
    ctx.arc(plan.ring.x, plan.ring.y, plan.ring.r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.textAlign = "left";
  for (const c of plan.counts) {
    ctx.font = c.font;
    const travel = (c.box.maxY - c.box.minY) * STEP_TRAVEL_PER_PX;
    if (c.from !== null) figures(ctx, c.from, c.x, c.y + travel * c.share, c.font, measure, c.color, c.alpha * (1 - c.share), tokens.ground, tokens.halo, c.halo);
    figures(ctx, c.text, c.x, c.y - travel * (1 - c.share), c.font, measure, c.color, c.alpha * c.share, tokens.ground, tokens.halo, c.halo);
  }
  ctx.textAlign = "center";
  ctx.lineWidth = tokens.outlinePx;
  for (const r of plan.ranks) {
    ctx.globalAlpha = r.alpha;
    ctx.beginPath();
    ctx.roundRect(r.x - r.half, r.y - r.half, r.half * 2, r.half * 2, tokens.tagRadiusPx);
    // The ground inside keeps a line passing under the tag from crossing its figure.
    ctx.fillStyle = tokens.ground;
    ctx.fill();
    ctx.strokeStyle = tokens.warning;
    ctx.stroke();
    ctx.font = r.font;
    ctx.fillStyle = tokens.warning;
    ctx.fillText(String(r.rank), r.x, r.y);
  }
  ctx.restore();
}
