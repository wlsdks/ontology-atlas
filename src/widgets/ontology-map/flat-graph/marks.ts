import { isProject } from "../dial/dial-model";
import { mixOver } from "../dial/ink";
import type { DialModel, Point } from "../dial/dial-shapes";
import { byId } from "./id-order";
import type { GraphLine } from "./attention";
import type { FlatGraphLayout, FlatGraphPaintTokens } from "./flat-graph-shapes";

export type GraphKind = "project" | "domain" | "capability" | "element";

export function zoomGrowth(zoomRatio: number, tokens: Pick<FlatGraphPaintTokens, "shrinkMin" | "growthMax">): number {
  return Math.min(tokens.growthMax, Math.max(tokens.shrinkMin, Math.sqrt(Math.max(0, zoomRatio))));
}

const projectRoomCache = new WeakMap<FlatGraphLayout, number>();

/** The median world distance from a project's centre to the nearest project or domain beside it. O(projects × marks), once per layout. */
function projectRoom(layout: FlatGraphLayout, projects: DialModel["projects"]): number {
  let room = projectRoomCache.get(layout);
  if (room === undefined) {
    const own = projects.flatMap(({ id }) => layout.positions.get(id) ?? []);
    const marks = [...own, ...layout.clusters.flatMap(({ domainId }) => layout.positions.get(domainId) ?? [])];
    const nearest = own.map((p) => marks.reduce((least, q) => (q === p ? least : Math.min(least, Math.hypot(q.x - p.x, q.y - p.y))), Infinity)).sort((a, b) => a - b);
    room = nearest[nearest.length >> 1] ?? Infinity;
    projectRoomCache.set(layout, room);
  }
  return room;
}

/**
 * The growth every mark draws at: `zoomGrowth`, or less in a folder of several projects whose
 * overview has no room for a project's name between its mark and the nearest one, down to
 * `shrinkMin`, the scale the map draws its marks at when it is zoomed far out. From there a mark
 * keeps its size on the map as the zoom grows, until it draws at the usual one, so a name clear of
 * every mark in the overview stays clear. The zoom step that holds the overview may round to a scale
 * under it, which is never drawn, so nothing is smaller there than in the overview.
 */
export function drawnGrowth(model: Pick<DialModel, "projects">, layout: FlatGraphLayout, tokens: FlatGraphPaintTokens, zoomRatio: number, scale: number): number {
  if (model.projects.length < 2 || zoomRatio <= 0) return zoomGrowth(zoomRatio, tokens);
  const drawn = Math.max(1, zoomRatio);
  const nameRow = tokens.nameGapPx + tokens.projectNamePx + tokens.namePadPx;
  const fits = (projectRoom(layout, model.projects) * (scale / zoomRatio) - nameRow) / (tokens.projectDiscPx + tokens.domainDiscPx);
  return Math.max(tokens.shrinkMin, Math.min(zoomGrowth(drawn, tokens), Math.min(1, Math.max(tokens.shrinkMin, fits)) * drawn));
}

/** Capability radius follows the square root of its element count. */
export function graphDiscRadiusPx(kind: GraphKind, elementCount: number, tokens: FlatGraphPaintTokens, growth: number): number {
  if (kind === "project") return tokens.projectDiscPx * growth;
  if (kind === "domain") return tokens.domainDiscPx * growth;
  if (kind === "element") return tokens.elementDotPx * growth;
  return Math.min(tokens.capDiscMaxPx, tokens.capDiscMinPx + tokens.capDiscGainPx * Math.sqrt(elementCount)) * growth;
}

/** The most of the pitch between two elements a dot's radius takes, so a lit dot (`LIT_DOT_SHARE`) still stops short of its neighbour. */
const ELEMENT_PITCH_FILL = 0.33;

/** An element dot's drawn radius at `scale`: its full size, or less where its elements stand closer than that, `elementPitch` apart in world units. */
export function elementDotRadiusPx(tokens: FlatGraphPaintTokens, growth: number, elementPitch: number, scale: number): number {
  return Math.min(graphDiscRadiusPx("element", 0, tokens, growth), elementPitch * scale * ELEMENT_PITCH_FILL);
}

/** The share of the distance between a crowded pair's centres that their two radii fill; the rest is the air between them. */
const CROWD_FILL = 0.8;

/** The radius under which a crowded capability stops shrinking: a dot the eye still counts. */
const CROWD_DOT_MIN_PX = 0.9;

/** The key under which the concepts with no domain share one room. */
export const ORPHAN_ROOM = "";
/** A lit element dot's radius, as a multiple of its resting one. */
export const LIT_DOT_SHARE = 1.5;

const discRoomCache = new WeakMap<FlatGraphLayout, Map<string, number>>();

/** The orphans whose nearest neighbour is measured: their golden-angle disc is evenly pitched, so a few stand for all. */
const ORPHAN_PROBES = 48;

/** World distance from each of the first `probes` points to its nearest other per px of their summed radii, at the least. O(probes × n). */
function tightestRoom(points: readonly Point[], radiiPx: readonly number[], probes: number): number {
  let room = Infinity;
  for (let i = 0; i < Math.min(probes, points.length); i += 1) {
    for (let j = i + 1; j < points.length; j += 1) {
      const pair = Math.hypot(points[i]!.x - points[j]!.x, points[i]!.y - points[j]!.y) / (radiiPx[i]! + radiiPx[j]!);
      if (pair < room) room = pair;
    }
  }
  return room;
}

/**
 * Per domain, the world distance its tightest pair of capability discs has per px of their summed
 * radii: under that scale the pair would overlap. O(members²) per cluster and O(orphans), once per layout.
 */
function capabilityDiscRoom(layout: FlatGraphLayout, tokens: FlatGraphPaintTokens): ReadonlyMap<string, number> {
  let byDomain = discRoomCache.get(layout);
  if (!byDomain) {
    byDomain = new Map();
    const roomOf = (key: string, ids: readonly string[], counts: readonly number[], probes: number) => {
      const points: Point[] = [];
      const radii: number[] = [];
      ids.forEach((id, i) => {
        const at = layout.positions.get(id);
        if (!at) return;
        points.push(at);
        radii.push(graphDiscRadiusPx("capability", counts[i]!, tokens, 1));
      });
      byDomain!.set(key, tightestRoom(points, radii, probes));
    };
    for (const c of layout.clusters) {
      const items = c.items.filter((it) => !it.direct);
      roomOf(c.domainId, items.map((it) => it.id), items.map((it) => it.elementIds.length), items.length);
    }
    roomOf(ORPHAN_ROOM, layout.orphanIds, layout.orphanIds.map(() => 0), ORPHAN_PROBES);
    discRoomCache.set(layout, byDomain);
  }
  return byDomain;
}

/**
 * The share of its full radius a capability disc keeps at this zoom: 1 while its domain's discs
 * stand apart, less once the tightest pair would touch, so a crowded star reads as separate dots.
 */
export function crowdShare(layout: FlatGraphLayout, roomKey: string, tokens: FlatGraphPaintTokens, scale: number, growth: number): number {
  const room = capabilityDiscRoom(layout, tokens).get(roomKey) ?? Infinity;
  return Math.min(1, (room * scale * CROWD_FILL) / growth);
}

/** A capability disc's drawn radius: its full size, shrunk with its star when the zoom crowds it, never under a countable dot. */
export function capabilityDiscRadiusPx(layout: FlatGraphLayout, roomKey: string, elementCount: number, tokens: FlatGraphPaintTokens, scale: number, growth: number): number {
  const full = graphDiscRadiusPx("capability", elementCount, tokens, growth);
  return Math.max(Math.min(full, CROWD_DOT_MIN_PX), full * crowdShare(layout, roomKey, tokens, scale, growth));
}

const orphanCache = new WeakMap<FlatGraphLayout, ReadonlySet<string>>();

/** The concepts no domain holds, as a set. */
export function orphansOf(layout: FlatGraphLayout): ReadonlySet<string> {
  let set = orphanCache.get(layout);
  if (!set) orphanCache.set(layout, (set = new Set(layout.orphanIds)));
  return set;
}

/**
 * A concept's resting radius at `scale` and `growth`, whatever its kind. The frame draws and names by
 * it, and the camera that frames a selection weighs the same names by it: with another size for one
 * disc the two put a name on different sides, and the frame's may stand under a panel. O(1).
 */
export function conceptRadiusPx(model: DialModel, layout: FlatGraphLayout, tokens: FlatGraphPaintTokens, id: string, scale: number, growth: number, elementPitch: number): number {
  if (isProject(model, id)) return graphDiscRadiusPx("project", 0, tokens, growth);
  if (model.domainById.has(id)) return graphDiscRadiusPx("domain", 0, tokens, growth);
  const capability = model.capabilityById.get(id);
  if (capability) return capabilityDiscRadiusPx(layout, model.domainOf.get(id)!, capability.elementIds.length, tokens, scale, growth);
  if (orphansOf(layout).has(id)) return capabilityDiscRadiusPx(layout, ORPHAN_ROOM, 0, tokens, scale, growth);
  return elementDotRadiusPx(tokens, growth, elementPitch, scale);
}

export function smoothstep(from: number, to: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from || 1)));
  return t * t * (3 - 2 * t);
}

/** A resting domain line: `from` depends on `to` through `count` relations; `lineKey` names it to the probe. */
export interface RestArc { key: string; lineKey: string; from: string; to: string; count: number }

const arcsCache = new WeakMap<DialModel, Map<number, RestArc[]>>();

/**
 * Directed domain dependencies, the most relations first and ties by key, cut to the budget, so no
 * pair left out has more relations than one kept. O(F log F) once per model and budget.
 */
export function restArcs(model: DialModel, budget: number): readonly RestArc[] {
  let byBudget = arcsCache.get(model);
  if (!byBudget) {
    byBudget = new Map();
    arcsCache.set(model, byBudget);
  }
  let hit = byBudget.get(budget);
  if (!hit) {
    const all: RestArc[] = [];
    for (const f of model.flows) {
      if (f.relatesOnly || f.a === f.b) continue;
      if (f.ab > 0) all.push({ key: `${f.a}>${f.b}`, lineKey: `rest:${f.a}>${f.b}`, from: f.a, to: f.b, count: f.ab });
      if (f.ba > 0) all.push({ key: `${f.b}>${f.a}`, lineKey: `rest:${f.b}>${f.a}`, from: f.b, to: f.a, count: f.ba });
    }
    hit = all.sort((p, q) => q.count - p.count || byId(p.key, q.key)).slice(0, Math.max(0, Math.round(budget)));
    byBudget.set(budget, hit);
  }
  return hit;
}

/**
 * Writes into `out` the trims, in screen px, at which a line leaves `from` and reaches `to`: each
 * disc, a taper's point a hair short of the one it reaches. A line runs from one concept's disc to
 * the other's and ends nowhere else; the frame draws and the names avoid the curve these trims cut.
 */
export function litLineTrimsInto(
  out: Float64Array, kind: GraphLine["kind"], discFrom: number, discTo: number, P: Pick<FlatGraphPaintTokens, "arcTrimPx">,
): void {
  out[0] = discFrom;
  out[1] = discTo + (kind === "needs" || kind === "neededBy" ? P.arcTrimPx / 2 : 0);
}

export interface ArcPath { a: Point; c: Point; b: Point; tip: Point; angle: number }

export function emptyArcPath(): ArcPath {
  const b = { x: 0, y: 0 };
  return { a: { x: 0, y: 0 }, c: { x: 0, y: 0 }, b, tip: b, angle: 0 };
}

function setPoint(p: Point, x: number, y: number): void {
  if (p.x !== x) p.x = x;
  if (p.y !== y) p.y = y;
}

/**
 * Writes a quadratic bowed to the left of travel, trimmed at both discs, into `path`; `tip` and
 * `angle` place the head. Unchanged values are not rewritten, so a still frame allocates nothing.
 * False when the discs leave no room for a curve.
 */
export function arcPathInto(path: ArcPath, from: Point, to: Point, bow: number, trimStart: number, trimEnd: number): boolean {
  if (Math.hypot(to.x - from.x, to.y - from.y) <= trimStart + trimEnd + 1) return false;
  curveInto(path, from, to, bow, trimStart, trimEnd);
  return true;
}

/** `arcPathInto` for discs with no room between them, when the bow alone carries the curve clear of both. */
export function curveInto(path: ArcPath, from: Point, to: Point, bow: number, trimStart: number, trimEnd: number): void {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const cx = (from.x + to.x) / 2 - dy * bow;
  const cy = (from.y + to.y) / 2 + dx * bow;
  const toStart = Math.hypot(cx - from.x, cy - from.y) || 1;
  const toEnd = Math.hypot(to.x - cx, to.y - cy) || 1;
  const bx = to.x - ((to.x - cx) / toEnd) * trimEnd;
  const by = to.y - ((to.y - cy) / toEnd) * trimEnd;
  setPoint(path.c, cx, cy);
  setPoint(path.a, from.x + ((cx - from.x) / toStart) * trimStart, from.y + ((cy - from.y) / toStart) * trimStart);
  setPoint(path.b, bx, by);
  const angle = Math.atan2(by - cy, bx - cx);
  if (path.angle !== angle) path.angle = angle;
}

export function hexRgb(hex: string): [number, number, number] {
  const h = hex.trim().replace("#", "");
  const full = h.length === 3 ? h.split("").map((ch) => ch + ch).join("") : h;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}

export function rgbaOf(hex: string, alpha: number): string {
  const [r, g, b] = hexRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${Math.round(Math.min(1, Math.max(0, alpha)) * 1000) / 1000})`;
}

const INK_LEVELS = 32;
const mixed = new Map<string, Map<string, string[]>>();

/** The ink pre-mixed over the ground at a quantised share, so a sunk disc stays opaque. */
export function sunk(ink: string, ground: string, share: number): string {
  const level = Math.round(Math.min(1, Math.max(0, share)) * INK_LEVELS);
  if (level >= INK_LEVELS) return ink;
  let byGround = mixed.get(ink);
  if (!byGround) mixed.set(ink, (byGround = new Map()));
  let levels = byGround.get(ground);
  if (!levels) byGround.set(ground, (levels = []));
  return (levels[level] ??= mixOver(ink, ground, level / INK_LEVELS));
}

const GLOW_SPRITE_PX = 64;
const LIGHT_SPRITE_PX = 256;
const GLOW_STOPS: readonly [number, number][] = [[0, 1], [0.22, 0.72], [0.45, 0.34], [0.7, 0.1], [1, 0]];
const glowSprites = new Map<string, CanvasImageSource | null>();
const lightSprites = new Map<string, CanvasImageSource | null>();

function radialSprite(cache: Map<string, CanvasImageSource | null>, ink: string, stops: readonly (readonly [number, number])[], px: number): CanvasImageSource | null {
  if (cache.has(ink)) return cache.get(ink)!;
  let sprite: CanvasImageSource | null = null;
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = px;
    canvas.height = px;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      const half = px / 2;
      const g = ctx.createRadialGradient(half, half, 0, half, half, half);
      for (const [at, alpha] of stops) g.addColorStop(at, rgbaOf(ink, alpha));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, px, px);
      sprite = canvas;
    }
  }
  cache.set(ink, sprite);
  return sprite;
}

/** A cached radial glow per ink, drawn with drawImage so no frame pays for a blur. */
export function glowSprite(ink: string): CanvasImageSource | null {
  return radialSprite(glowSprites, ink, GLOW_STOPS, GLOW_SPRITE_PX);
}

/** A cached cluster light per hue at full strength; a frame scales it and sets `globalAlpha`. */
export function lightSprite(ink: string): CanvasImageSource | null {
  return radialSprite(lightSprites, ink, LIGHT_STOPS, LIGHT_SPRITE_PX);
}

/** Stops of an edgeless falloff: a Gaussian sampled densely enough that 8-bit steps do not band. */
const LIGHT_STOPS: readonly [number, number][] = Array.from({ length: 13 }, (_, i) => {
  const t = i / 12;
  return [t, Math.exp(-4.2 * t * t) * (1 - t)] as [number, number];
});
