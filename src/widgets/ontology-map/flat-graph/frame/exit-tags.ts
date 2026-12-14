import type { Box } from "../../dial/dial-shapes";
import type { ArcPath } from "../marks";
import { font } from "../names/titles";
import { labelFontFamily } from "../../render/labels";
import { LINE_LEAST_PX, placeExitTags, plateOf, restartTagObstacles, setTagEdge, standTag, tagLeft } from "./exit-tag-place";
import { screenAt } from "./place";
import { F, type Arc } from "./state";

/** Where a lit line leaves the free map: the name of the concept it runs to, held just inside that edge. */
export interface ExitTag {
  text: string;
  /** The concept it names. */
  far: string;
  /** The words drawn, the arrow on the edge's side. */
  label: string;
  /** The label's width, px. */
  w: number;
  /** The arrow's end of the label: the edge's air in from it, or the label's middle on a top or bottom edge. */
  x: number;
  y: number;
  edge: "left" | "right" | "top" | "bottom";
  /** Where along that edge its line leaves, px, and where the tag stands. */
  leaves: number;
  at: number;
  /** What the tags of one edge are ordered by. */
  order: number;
  /** Whether its edge has a clear place for it. */
  fits: boolean;
  /** Whether this frame it leaves where it stood, keeps its stand or moves along from it, or is still coming in. */
  move: "leaves" | "keeps" | "comes";
  /** How far it has come in where it stands, 0 to 1, which its line's end goes to it by. */
  share: number;
  /** How far its line runs on past the edge to its end's own disc, 0 to 1: all the way while the edge has no place for the tag. */
  runsOn: number;
  ink: string;
  alpha: number;
  /** Whether its far end is off the free map; a tag whose end has come back only fades out. */
  gone: boolean;
  /** The share of its line, from the selection, that lies inside the free map; -1 with its far end back on it. */
  inside: number;
  /** The line it names, ended at this tag once the tags are arranged. */
  arc: Arc | null;
  /** Whether that line runs from the selection, so its cut end is its curve's end. */
  fromFocus: boolean;
}

const pool: ExitTag[] = [];
let count = 0;

/** How far a tag has come in before the names under it give way. */
const TAG_OBSTACLE_FROM = 0.5;
/** Samples along a line's curve when finding where it leaves the free map. */
const EXIT_SAMPLES = 24;
const EXIT_REFINE = 8;
/** The share of its run a line has drawn before its tag starts to show. */
const SHOW_FROM = 0.8;
/** How far out of sight an end goes, px, while a line no tag ends draws back from it to the free map's edge. */
const OUT_OF_SIGHT_PX = 24;

/** How far each far end has given its place to its tag, 0 to 1: as far as the tag is drawn. */
const exited = new Map<string, number>();

export function restartExitTags(): void {
  count = 0;
  tagBoxCount = 0;
  restartTagObstacles();
  exited.clear();
}

/** How far `id`'s disc and name have given way to its tag this frame, 0 to 1, read once the tags are arranged. O(1). */
export const exitedShare = (id: string): number => exited.get(id) ?? 0;

const smooth = (from: number, to: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

function pointAt(path: ArcPath, t: number, out: { x: number; y: number }): void {
  const u = 1 - t;
  out.x = u * u * path.a.x + 2 * u * t * path.c.x + t * t * path.b.x;
  out.y = u * u * path.a.y + 2 * u * t * path.c.y + t * t * path.b.y;
}

const probe = { x: 0, y: 0 };

const offMap = ({ x, y }: { x: number; y: number }): boolean => {
  const r = F.input.freeRect;
  return x < r.minX || x > r.maxX || y < r.minY || y > r.maxY;
};

/** Whether `id` is an end the free map has lost: its centre is off it, so a tag names it there. O(1). */
export function endGone(id: string): boolean {
  const at = id === F.attention.focusId ? undefined : screenAt(id);
  return at !== undefined && offMap(at);
}

function conceptText(id: string): string | null {
  const { model } = F;
  return model.capabilityById.get(id)?.label ?? model.domainById.get(id)?.label ?? F.input.elementLabel(id) ?? null;
}

/**
 * How far along a lit line of the selection `focusId` to `farId`, as a share of it from the
 * selection's end, the line leaves the free map toward an end gone from it: 1 for a line that stops
 * inside, 0 for one that starts past the edge, -1 for an end still on the map or a selection off it.
 * Sampled from the selection's end, then halved down to the edge. O(EXIT_SAMPLES + EXIT_REFINE).
 */
function exitShare(path: ArcPath, fromFocus: boolean, focusId: string, farId: string): number {
  const focus = screenAt(focusId);
  if (!endGone(farId) || focus === undefined || offMap(focus)) return -1;
  if (offMap(fromFocus ? path.a : path.b)) return 0;
  let inside = 0;
  let out = 1;
  for (let i = 1; i <= EXIT_SAMPLES; i += 1) {
    const s = i / EXIT_SAMPLES;
    pointAt(path, fromFocus ? s : 1 - s, probe);
    if (offMap(probe)) {
      out = s;
      break;
    }
    inside = s;
  }
  if (inside === 1) return 1;
  for (let i = 0; i < EXIT_REFINE; i += 1) {
    const mid = (inside + out) / 2;
    pointAt(path, fromFocus ? mid : 1 - mid, probe);
    if (offMap(probe)) out = mid;
    else inside = mid;
  }
  return inside;
}

/**
 * Leaves in `probe` where a line's `start` on the selection's rim stands, or with the rim past the free
 * map's edge where the way to it from the selection's centre crosses that edge. O(1).
 */
function startInside(start: { x: number; y: number }): void {
  const r = F.input.freeRect;
  const from = F.attention.focusId === null ? undefined : screenAt(F.attention.focusId);
  const { x, y } = from ?? start;
  const dx = start.x - x;
  const dy = start.y - y;
  const across = dx > 0 ? (r.maxX - x) / dx : dx < 0 ? (r.minX - x) / dx : 1;
  const down = dy > 0 ? (r.maxY - y) / dy : dy < 0 ? (r.minY - y) / dy : 1;
  // A tag may outlast its selection's stay on the free map by its fade.
  const share = Math.max(0, Math.min(1, across, down));
  probe.x = x + dx * share;
  probe.y = y + dy * share;
}

/** How much of the disc of `id` is in sight, down from 1 to 0 as its centre goes `OUT_OF_SIGHT_PX` off the canvas or under the chrome. O(obstacles). */
function inSight(id: string): number {
  const at = screenAt(id);
  if (at === undefined) return 0;
  let hidden = Math.max(-at.x, at.x - F.W, -at.y, at.y - F.H);
  const chrome = F.input.nameObstacles;
  if (chrome) for (let i = 0; i < chrome.length; i += 1) {
    const box = chrome[i]!;
    hidden = Math.max(hidden, Math.min(at.x - box.minX, box.maxX - at.x, at.y - box.minY, box.maxY - at.y));
  }
  return 1 - within(hidden / OUT_OF_SIGHT_PX, 0, 1);
}

/** Cuts a line to a far end off the free map at the edge it leaves by, as far as that end's disc no longer `shows`, 0 to 1. O(1). */
function endAtEdge(arc: Arc, fromFocus: boolean, inside: number, shows: number): void {
  const kept = inside + (1 - inside) * shows;
  if (kept < 1) cutArc(arc, fromFocus ? 0 : 1 - kept, fromFocus ? kept : 1, fromFocus);
}

/**
 * Ends a lit line from the selection `focusId` to `farId` where that end is gone from the free map: at
 * the tag that names it there once the frame's tags are arranged, or, `reach` of its run too short for
 * one, at the end's disc while that is in sight and else at the edge. O(EXIT_SAMPLES + EXIT_REFINE).
 */
export function endAtFar(arc: Arc, farId: string, fromFocus: boolean, focusId: string, ink: string, reach: number): void {
  const inside = exitShare(arc.path, fromFocus, focusId, farId);
  if (!addExitTag(arc, farId, fromFocus, ink, reach, inside) && inside >= 0) endAtEdge(arc, fromFocus, inside, inSight(farId));
}

/**
 * Records a tag for a lit line of the selection whose far end is gone from the free map: the line's own
 * ink names where it goes at the point it leaves, `inside` of the way from the selection (from
 * `exitShare`), and one the frame before drew for an end since come back, to fade out. False where the
 * line gets none. O(1).
 */
function addExitTag(arc: Arc, farId: string, fromFocus: boolean, ink: string, reach: number, inside: number): boolean {
  const gone = inside >= 0;
  const drawn = F.reducedMotion ? undefined : F.names.tags.get(arc.key);
  const fades = drawn !== undefined && drawn.frame === F.frame - 1 && drawn.share > 0;
  if (reach < SHOW_FROM || (!gone && !fades)) return false;
  const text = conceptText(farId);
  const far = screenAt(farId);
  if (!text || !far) return false;
  if (inside > 0) pointAt(arc.path, fromFocus ? inside : 1 - inside, probe);
  else startInside(fromFocus ? arc.path.a : arc.path.b);
  const r = F.input.freeRect;
  // The edge the line crosses, or for a line that stops inside the edge its end is past.
  const p = inside < 1 ? probe : far;
  const least = Math.min(p.x - r.minX, r.maxX - p.x, p.y - r.minY, r.maxY - p.y);
  const edge = !gone ? drawn!.placeEdge : least === p.x - r.minX ? "left" : least === r.maxX - p.x ? "right" : least === p.y - r.minY ? "top" : "bottom";
  const tag = pool[count] ?? (pool[count] = { text: "", far: "", label: "", w: 0, x: 0, y: 0, edge: "left", leaves: 0, at: 0, order: 0, fits: true, move: "comes", share: 1, runsOn: 0, ink: "", alpha: 0, gone: true, inside: 0, arc: null, fromFocus: true });
  count += 1;
  tag.text = text;
  tag.far = farId;
  tag.gone = gone;
  tag.inside = inside;
  setTagEdge(tag, edge);
  // The tag stands where its line meets the edge, its arrow at the edge and its words toward the selection.
  tag.leaves = !gone ? drawn!.place : edge === "left" || edge === "right" ? p.y : p.x;
  standTag(tag, tag.leaves);
  tag.ink = ink;
  tag.alpha = smooth(SHOW_FROM, 1, reach);
  tag.arc = arc;
  tag.fromFocus = fromFocus;
  return true;
}

/** Air a line ends short of its tag's plate, px. */
const TAG_AIR_PX = 3;

const arranged: ExitTag[] = [];
/** This frame's shown tags' boxes, after the chrome's, so names give way to a tag as to a toolbar. */
const withTags: Box[] = [];
let tagBoxCount = 0;

/** The chrome boxes names keep clear of, with every tag past half shown this frame. O(obstacles + tags). */
export function obstaclesWithTags(chrome: readonly Box[]): readonly Box[] {
  if (tagBoxCount === 0) return chrome;
  withTags.length = 0;
  for (const box of chrome) withTags.push(box);
  for (let i = 0; i < tagBoxCount; i += 1) withTags.push(tagBoxPool[i]!);
  return withTags;
}
const tagBoxPool: Box[] = [];

/** A tag's plate with the air its line ends short of it, reused so arranging a tag allocates nothing. */
const around: Box = { minX: 0, maxX: 0, minY: 0, maxY: 0 };

/**
 * Stands the frame's tags clear of the selection's name, the other lit names and one another, then
 * ends each tag's line where it meets the tag's plate, so every line arrives at its own name; one whose
 * tag found no place ends at its far end's disc, unless another line's tag took that disc's place.
 * O(tags × (samples + obstacles)), past placing the tags.
 */
export function arrangeExitTags(): void {
  if (count === 0) return;
  arranged.length = count;
  for (let i = 0; i < count; i += 1) arranged[i] = pool[i]!;
  placeExitTags(arranged);
  for (let i = 0; i < count; i += 1) {
    const tag = arranged[i]!;
    tag.alpha *= tag.share;
    exited.set(tag.far, Math.max(exitedShare(tag.far), tag.alpha));
  }
  for (let i = 0; i < count; i += 1) {
    const tag = arranged[i]!;
    if (tag.arc === null) continue;
    if (tag.gone) endAtEdge(tag.arc, tag.fromFocus, tag.inside, inSight(tag.far) * tag.runsOn * (1 - exitedShare(tag.far) + tag.alpha));
    plateOf(tag, around);
    around.minX -= TAG_AIR_PX;
    around.maxX += TAG_AIR_PX;
    around.minY -= TAG_AIR_PX;
    around.maxY += TAG_AIR_PX;
    if (tag.share > 0) endAtTag(tag.arc, tag.fromFocus, around, tag.edge, tag.share);
    // A line that has its tag reads as running into it: the fade at its cut end gives way as the tag comes in.
    if (tag.fromFocus) tag.arc.fadeEnd *= 1 - tag.alpha;
    else tag.arc.fadeStart *= 1 - tag.alpha;
    if (tag.alpha < TAG_OBSTACLE_FROM) continue;
    const kept = tagBoxPool[tagBoxCount] ?? (tagBoxPool[tagBoxCount] = { minX: 0, maxX: 0, minY: 0, maxY: 0 });
    tagBoxCount += 1;
    kept.minX = around.minX;
    kept.maxX = around.maxX;
    kept.minY = around.minY;
    kept.maxY = around.maxY;
  }
}

/** Where the line last read lands on its tag. */
const landing = { x: 0, y: 0 };

const within = (v: number, from: number, to: number) => Math.min(to, Math.max(from, v));

/**
 * Finds where a line from `start` lands on a tag's `box`: the middle of the tag's inner side, and as
 * the tag reaches back to within `LINE_LEAST_PX` of the start, round its corner onto the side that
 * faces the start. O(1).
 */
function landOn(box: Box, edge: ExitTag["edge"], start: { x: number; y: number }): void {
  const middleX = (box.minX + box.maxX) / 2;
  const middleY = (box.minY + box.maxY) / 2;
  const way = edge === "right" || edge === "bottom" ? 1 : -1;
  if (edge === "left" || edge === "right") {
    const inner = way > 0 ? box.minX : box.maxX;
    const over = within((start.x - inner) * way + LINE_LEAST_PX, 0, box.maxX - box.minX);
    landing.x = inner + way * over;
    landing.y = middleY + (within(start.y, box.minY, box.maxY) - middleY) * Math.min(1, over / LINE_LEAST_PX);
  } else {
    const inner = way > 0 ? box.minY : box.maxY;
    const over = Math.max(0, (start.y - inner) * way + LINE_LEAST_PX);
    const turned = Math.min(1, over / LINE_LEAST_PX);
    landing.x = middleX + (within(start.x, box.minX, box.maxX) - middleX) * turned;
    landing.y = inner + (middleY - inner) * turned;
  }
}

/** Whether the point of the line last read is level with where that line lands. */
const reachedLanding = (edge: ExitTag["edge"]): boolean =>
  edge === "left" ? probe.x <= landing.x : edge === "right" ? probe.x >= landing.x : edge === "top" ? probe.y <= landing.y : probe.y >= landing.y;

/**
 * Ends `arc` on its tag's `box`: cut where, run from the selection's end, it comes level with the
 * tag, then turned about the selection to land on it, its bow kept. `share` of the way: a line runs
 * to the edge while its tag is out, and to the tag as it comes in. O(EXIT_SAMPLES + EXIT_REFINE).
 */
function endAtTag(arc: Arc, fromFocus: boolean, box: Box, edge: ExitTag["edge"], share: number): void {
  const path = arc.path;
  const start = fromFocus ? path.a : path.b;
  startInside(start);
  path.c.x += ((probe.x - start.x) * share) / 2;
  path.c.y += ((probe.y - start.y) * share) / 2;
  start.x += (probe.x - start.x) * share;
  start.y += (probe.y - start.y) * share;
  landOn(box, edge, start);
  let clear = 0;
  let met = -1;
  for (let i = 1; i <= EXIT_SAMPLES; i += 1) {
    const s = i / EXIT_SAMPLES;
    pointAt(path, fromFocus ? s : 1 - s, probe);
    if (reachedLanding(edge)) {
      met = s;
      break;
    }
    clear = s;
  }
  // A tag raised to the chrome above the free map can stand past its line's far end: the whole line
  // stays and its end still lands on the tag.
  if (met >= 0) {
    for (let i = 0; i < EXIT_REFINE; i += 1) {
      const mid = (clear + met) / 2;
      pointAt(path, fromFocus ? mid : 1 - mid, probe);
      if (reachedLanding(edge)) met = mid;
      else clear = mid;
    }
    const kept = 1 - share * (1 - clear);
    cutArc(arc, fromFocus ? 0 : 1 - kept, fromFocus ? kept : 1, fromFocus);
  }
  const end = fromFocus ? path.b : path.a;
  const fromX = end.x;
  const fromY = end.y;
  end.x += (landing.x - fromX) * share;
  end.y += (landing.y - fromY) * share;
  let dx = end.x - fromX;
  let dy = end.y - fromY;
  // The line leaves the selection's rim toward where it now lands, so one whose tag made way does not hook back.
  const disc = F.attention.focusId === null ? undefined : screenAt(F.attention.focusId);
  if (disc) {
    const was = Math.atan2(fromY - disc.y, fromX - disc.x);
    const turn = Math.atan2(Math.sin(Math.atan2(end.y - disc.y, end.x - disc.x) - was), Math.cos(Math.atan2(end.y - disc.y, end.x - disc.x) - was));
    const offX = start.x - disc.x;
    const offY = start.y - disc.y;
    const x = disc.x + offX * Math.cos(turn) - offY * Math.sin(turn);
    const y = disc.y + offX * Math.sin(turn) + offY * Math.cos(turn);
    dx += x - start.x;
    dy += y - start.y;
    start.x = x;
    start.y = y;
  }
  // The control point takes half of what both ends moved, so the curve bends, never kinks.
  path.c.x += dx / 2;
  path.c.y += dy / 2;
}

/**
 * Keeps the share `t0` to `t1` of `arc`'s curve, a quadratic cut by blossoming, and fades the cut end
 * out over as much of the line as was cut off, the line's own fade at most. O(1).
 */
export function cutArc(arc: Arc, t0: number, t1: number, cutAtEnd: boolean): void {
  const { a, c, b } = arc.path;
  const lost = Math.hypot(b.x - a.x, b.y - a.y) * (1 - t1 + t0);
  const u0 = 1 - t0;
  const u1 = 1 - t1;
  const mid = t0 * u1 + u0 * t1;
  const cx = u0 * u1 * a.x + mid * c.x + t0 * t1 * b.x;
  const cy = u0 * u1 * a.y + mid * c.y + t0 * t1 * b.y;
  const ax = u0 * u0 * a.x + 2 * u0 * t0 * c.x + t0 * t0 * b.x;
  const ay = u0 * u0 * a.y + 2 * u0 * t0 * c.y + t0 * t0 * b.y;
  const bx = u1 * u1 * a.x + 2 * u1 * t1 * c.x + t1 * t1 * b.x;
  const by = u1 * u1 * a.y + 2 * u1 * t1 * c.y + t1 * t1 * b.y;
  a.x = ax;
  a.y = ay;
  c.x = cx;
  c.y = cy;
  b.x = bx;
  b.y = by;
  const fade = Math.min(0.5, Math.min(F.P.lineFadePx, lost) / (Math.hypot(bx - ax, by - ay) || 1));
  if (cutAtEnd) arc.fadeEnd = Math.max(arc.fadeEnd, fade);
  else arc.fadeStart = Math.max(arc.fadeStart, fade);
}

/** A tag at or below this ink is not drawn. */
const TAG_DRAWN_ALPHA = 0.01;
/** The plate last measured, reused so reading a tag's plate allocates nothing. */
const plate: Box = { minX: 0, maxX: 0, minY: 0, maxY: 0 };

/** Hands `visit` the plate of every tag the last frame drew. O(tags). */
export function eachDrawnExitTag(visit: (minX: number, minY: number, maxX: number, maxY: number) => void): void {
  for (let i = 0; i < count; i += 1) {
    const tag = pool[i]!;
    if (tag.alpha <= TAG_DRAWN_ALPHA) continue;
    const box = plateOf(tag, plate);
    visit(box.minX, box.minY, box.maxX, box.maxY);
  }
}

/** Paints the frame's arranged tags on their plates. O(tags). */
export function paintExitTags(ctx: CanvasRenderingContext2D, ground: string, halo: string): void {
  if (count === 0) return;
  const P = F.P;
  const px = P.capNamePx;
  ctx.save();
  ctx.font = font(500, px, labelFontFamily());
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  for (let i = 0; i < count; i += 1) {
    const tag = pool[i]!;
    if (tag.alpha <= TAG_DRAWN_ALPHA) continue;
    const left = tagLeft(tag);
    const box = plateOf(tag, plate);
    ctx.globalAlpha = tag.alpha * P.backingAlpha;
    ctx.fillStyle = ground;
    ctx.beginPath();
    ctx.roundRect(box.minX, box.minY, box.maxX - box.minX, box.maxY - box.minY, P.backingRadiusPx);
    ctx.fill();
    ctx.globalAlpha = tag.alpha;
    ctx.lineWidth = P.nameHaloPx;
    ctx.strokeStyle = halo;
    ctx.strokeText(tag.label, left, tag.y);
    ctx.fillStyle = tag.ink;
    ctx.fillText(tag.label, left, tag.y);
  }
  ctx.restore();
}
