import type { Box, DialLightFrame, Point } from "../../dial/dial-shapes";
import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import { agentPlan, CHANGED_INK_MIN, CHANGED_RIM_PX, isDrawnAsDisc, isOnMap, markRadius, standIn, type DiscTint } from "../agent/agent-plan";
import { inkOf, onScreen, screenOf, segmentOnScreen } from "../frame/place";
import { DOT_ALPHA, DRAWN_INK, F as frameState, framePlan, type Disc, type Dot, type Name } from "../frame/state";
import { arcPathInto, emptyArcPath, sunk, type ArcPath, type RestArc } from "../marks";
import { boxUnderAny } from "../names";
import type { ArrivalMotion } from "./arrival-motion";
import type { DrawnLabel, DrawnMark } from "./map-change";

// A module-local name: see `F` in ../frame/state.
const F = frameState;

const LINE_LEAVES_PX = 3;
const LINE_ENDS_SHORT_PX = 4;
export const NEW_RELATION_PX = 3.4;
/** An outline goes when a new concept lands within this many of its radii. */
const OUTLINE_ROOM = 1.5;

export interface GrowingLine { from: Point; to: Point; alpha: number; ink: string }
export interface NewRelationLine { key: string; path: ArcPath; reach: number; alpha: number; ink: string }
export interface GoneLine { path: ArcPath; alpha: number; ink: string }
export interface Outline { at: Point; r: number; alpha: number; stays: number; ink: string; name: readonly DrawnLabel[]; nameInk: string }

/** What this frame draws of the last saves, beside the tints the new concepts' own marks take. */
export const arrivalPlan = { lines: [] as GrowingLine[], relations: [] as NewRelationLine[], gone: [] as GoneLine[], outlines: [] as Outline[] };

export function clearArrivalPlan(): void {
  arrivalPlan.lines.length = 0;
  arrivalPlan.relations.length = 0;
  arrivalPlan.gone.length = 0;
  arrivalPlan.outlines.length = 0;
}

/** What the last Flat frame drew of the last saves: for the browser probe. */
export function lastArrivals(): typeof arrivalPlan & { sizes: Record<string, number> } {
  return { ...structuredClone(arrivalPlan), sizes: Object.fromEntries([...agentPlan.discs, ...agentPlan.dots].map(([mark, { size }]) => [mark.id, size])) };
}

/** The share of its ink a resting line to `id` keeps while the new concept's own line stands over it. O(1). */
export function restingLineShare(id: string): number {
  return F.arrival === null ? 1 : 1 - F.arrival.newnessOf(id);
}

/** The share of its ink a resting line between two domains keeps while every relation it stands for is new and drawn itself. O(new relations). */
export function restingFlowShare({ from, to, count }: RestArc): number {
  if (F.arrival === null) return 1;
  let fresh = 0;
  let shown = 0;
  for (const relation of F.arrival.relationFrames()) {
    if (F.model.domainOf.get(relation.from) !== from || F.model.domainOf.get(relation.to) !== to) continue;
    fresh += 1;
    shown = Math.max(shown, relation.alpha);
  }
  return fresh < count ? 1 : 1 - shown;
}

/** Colours the new concepts and lays the new and the removed over the frame's marks. O(marks drawn + arrivals × names). */
export function planArrivals(arrival: ArrivalMotion, tokens: OntologyMapTokens): void {
  clearArrivalPlan();
  const discs = new Map<string, Disc>();
  const dots = new Map<string, Dot>();
  arrival.eachBorn((id, owner, newness) => {
    if (discs.size === 0) {
      for (const list of [framePlan.discs, framePlan.domains, framePlan.project]) for (const disc of list) discs.set(disc.id, disc);
      for (const dot of framePlan.dots) dots.set(dot.id, dot);
    }
    if (!isOnMap(id)) return;
    const size = arrival.sizeOf(id);
    const disc = discs.get(id);
    const dot = dots.get(id);
    const lit = Math.max(CHANGED_INK_MIN, owner === null ? 1 : inkOf(owner));
    if (disc) tintDisc(disc, newness, newness, size, lit, tokens);
    if (dot) tintDot(dot, newness, size, lit, tokens);
    const shown = disc ? 1 : Math.min(1, (dot?.alpha ?? 0) / DOT_ALPHA);
    if (owner === null || !isOnMap(owner)) return;
    // A new concept the zoom hides shows as a changed rim on the group that holds it.
    const group = discs.get(owner);
    if (group && !isDrawnAsDisc(id) && shown < 1) tintDisc(group, 0, newness * (1 - shown), arrival.sizeOf(owner), lit, tokens);
    const from = screenOf(owner);
    const to = screenOf(id);
    const reach = arrival.reachOf(id);
    const alpha = newness * lit * (isDrawnAsDisc(id) ? 1 : shown);
    if (reach <= 0 || alpha <= DRAWN_INK || !segmentOnScreen(from, to)) return;
    arrivalPlan.lines.push({ from: { x: from.x, y: from.y }, to: { x: from.x + (to.x - from.x) * reach, y: from.y + (to.y - from.y) * reach }, alpha, ink: tokens.recentChange });
  });
  planRelations(arrival, tokens);
  planOutlines(arrival, tokens);
}

function tintDisc(disc: Disc, core: number, rim: number, size: number, lit: number, tokens: OntologyMapTokens): void {
  const isCapability = F.model.capabilityById.has(disc.id) || F.orphans.has(disc.id);
  const own: DiscTint = agentPlan.discs.get(disc) ?? {
    core: disc.hue, coreInk: disc.ink * (disc.focus ? 1 : F.P.coreAlpha), rim: disc.hue, rimInk: disc.ink, rimPx: isCapability ? F.P.capRimPx : F.P.domainRimPx, size: 1,
  };
  agentPlan.discs.set(disc, {
    core: sunk(tokens.recentChange, own.core, core), coreInk: Math.max(own.coreInk, lit * core),
    rim: sunk(tokens.recentChange, own.rim, rim), rimInk: Math.max(own.rimInk, lit * rim),
    rimPx: own.rimPx + (Math.max(own.rimPx, CHANGED_RIM_PX) - own.rimPx) * rim,
    size,
  });
}

function tintDot(dot: Dot, newness: number, size: number, lit: number, tokens: OntologyMapTokens): void {
  const own = agentPlan.dots.get(dot) ?? { ink: dot.hue, share: 0 };
  dot.ink = Math.max(dot.ink, lit * newness);
  agentPlan.dots.set(dot, { ink: sunk(tokens.recentChange, own.ink, newness), share: Math.max(own.share, newness), size });
}

function pathBetween({ from, to }: { from: string; to: string }): { path: ArcPath; ink: number } | null {
  const [a, b] = [standIn(from), standIn(to)];
  // The person's own selection draws its relations itself.
  const chosen = F.input.focusedNodeId;
  if (a === null || b === null || a === b || (chosen !== null && [from, to, a, b].includes(chosen))) return null;
  const [start, end] = [screenOf(a), screenOf(b)];
  const path = emptyArcPath();
  if (!segmentOnScreen(start, end) || !arcPathInto(path, start, end, F.P.lineBow, markRadius(a) + LINE_LEAVES_PX, markRadius(b) + LINE_ENDS_SHORT_PX)) return null;
  return { path, ink: Math.max(CHANGED_INK_MIN, Math.min(inkOf(a), inkOf(b))) };
}

function planRelations(arrival: ArrivalMotion, tokens: OntologyMapTokens): void {
  for (const { key, from, to, reach, alpha } of arrival.relationFrames()) {
    const drawn = reach > 0 && alpha > DRAWN_INK ? pathBetween({ from, to }) : null;
    if (drawn) arrivalPlan.relations.push({ key, path: drawn.path, reach, alpha: alpha * drawn.ink, ink: tokens.recentChange });
  }
  for (const { of, alpha } of arrival.cutFrames()) {
    const drawn = pathBetween(of);
    if (drawn) arrivalPlan.gone.push({ path: drawn.path, alpha: alpha * drawn.ink * GONE_LINE_ALPHA, ink: tokens.recentChange });
  }
}

const GONE_LINE_ALPHA = 0.8;

function planOutlines(arrival: ArrivalMotion, tokens: OntologyMapTokens): void {
  const outlines = arrival.outlineFrames();
  if (outlines.length === 0) return;
  const landing: Point[] = [];
  arrival.eachBorn((id) => { if (isOnMap(id)) landing.push(screenOf(id)); });
  for (const { of, alpha, stays } of outlines) {
    const at = { x: of.x * F.scale + F.originX, y: of.y * F.scale + F.originY };
    if (landing.some((point) => Math.hypot(point.x - at.x, point.y - at.y) < of.r * OUTLINE_ROOM)) {
      arrival.clearOutline(of.id);
      continue;
    }
    if (onScreen(at)) arrivalPlan.outlines.push({ at, r: of.r, alpha, stays, ink: tokens.recentChange, name: of.name, nameInk: F.tokens.inks.name });
  }
}

/** The room an outline and its name keep to themselves, on screen. */
function roomsOf({ at, r, name }: Outline): Box[] {
  return [{ minX: -r, maxX: r, minY: -r, maxY: r }, ...name.map(({ box }) => box)]
    .map((box) => ({ minX: at.x + box.minX, maxX: at.x + box.maxX, minY: at.y + box.minY, maxY: at.y + box.maxY }));
}

/** The names of new concepts come in after their discs, in the colour of a change. O(names drawn × outlines). */
export function tintArrivedNames(arrival: ArrivalMotion, names: readonly Name[], tokens: OntologyMapTokens): void {
  const rooms = arrivalPlan.outlines.map((outline) => ({ boxes: roomsOf(outline), stays: outline.stays }));
  for (const name of names) {
    const [ox, oy, { box }] = [name.x - name.name.dx, name.y - name.name.dy, name.name];
    // A name that takes the room a removed one left waits until its outline has gone.
    for (const { boxes, stays } of rooms) if (boxUnderAny(boxes, ox + box.minX, ox + box.maxX, oy + box.minY, oy + box.maxY)) name.ink *= 1 - stays;
    const newness = arrival.newnessOf(name.name.id);
    if (newness <= 0) continue;
    name.color = sunk(tokens.recentChangeName, name.color, newness);
    name.ink *= arrival.nameShareOf(name.name.id);
  }
}

/** The light that runs along the relations just drawn, null when none is due. */
export function arrivalLight(arrival: ArrivalMotion | null): DialLightFrame | null {
  const light = arrival?.light() ?? null;
  if (light === null) return null;
  const due = new Set(light.relations.map(({ key }) => key));
  const chords = arrivalPlan.relations.filter(({ key }) => due.has(key)).map(({ key, path: { a, c, b } }) => ({ key, sourceDomain: "", targetDomain: "", a, c, b, widthPx: NEW_RELATION_PX, chipRadiusPx: 0, arrivalBloom: false }));
  return { attentionKey: light.key, focused: true, inkMix: 1, chords };
}

/** The mark of each concept as the last Flat frame drew it, for what a save takes off the map. O(marks + names drawn). */
export function lastDrawnMarks(): ReadonlyMap<string, DrawnMark> {
  const marks = new Map<string, DrawnMark & { name: DrawnLabel[] }>();
  const screens = new Map<string, Point>();
  for (const list of [framePlan.discs, framePlan.domains, framePlan.project, framePlan.dots]) for (const { id, x, y, r } of list) {
    marks.set(id, { x: (x - F.originX) / F.scale, y: (y - F.originY) / F.scale, r, name: [] });
    screens.set(id, { x, y });
  }
  for (const { name, x, y, fading, ink } of framePlan.names) {
    const at = screens.get(name.id);
    if (!at || fading || ink < LEGIBLE_INK) continue;
    const { minX, maxX, minY, maxY } = name.box;
    const [ox, oy] = [x - name.dx - at.x, y - name.dy - at.y];
    marks.get(name.id)!.name.push({ text: name.text, font: name.font, align: name.align, dx: x - at.x, dy: y - at.y, box: { minX: minX + ox, maxX: maxX + ox, minY: minY + oy, maxY: maxY + oy } });
  }
  return marks;
}

/** The box round each concept's name as the last Flat frame drew it, in whole world units so a still map answers alike. O(marks + names drawn). */
export function lastDrawnNameBoxes(): ReadonlyMap<string, Box> {
  const boxes = new Map<string, Box>();
  for (const [id, { x, y, name }] of lastDrawnMarks()) {
    if (name.length === 0) continue;
    const reach = (side: keyof Box, most: typeof Math.max) => most(...name.map(({ box }) => box[side])) / F.scale;
    boxes.set(id, { minX: Math.floor(x + reach("minX", Math.min)), minY: Math.floor(y + reach("minY", Math.min)), maxX: Math.ceil(x + reach("maxX", Math.max)), maxY: Math.ceil(y + reach("maxY", Math.max)) });
  }
  return boxes;
}

const LEGIBLE_INK = 0.3;
