import { arcCrossesBox } from "../names/lit-lines";
import type { Box, Point } from "../../dial/dial-shapes";
import { inkUnder } from "../attention";
import { ARRIVAL_STEP_MS, FLAT_MOTION, inkToward } from "../motion";
import { nameBlockDraws, nameBlockEnd } from "../names";
import { sideOf, type PlacedName } from "../names/placed-name";
import { blockAbove } from "../names/titles";
import { FLAT_TIER_TIMING, tierNameAlpha } from "../../morph/tier-assembly";
import { addLitBox, addOwnName } from "./exit-tag-place";
import { endGone, exitedShare } from "./exit-tags";
import { grownMarks, nameClear, onGrownDot, onLitLine, onMark, CAPTION_ROWS } from "./name-room";
import { loadInk, ownerStepBack, screenAt, discRadius, dotRadius } from "./place";

import { DRAWN_INK, names, L, type DrawnName, MARK_STEP_MAX_MS, NAME_REST_PX, ROOM_GONE_PX, F as frameState, scratch } from "./state";

// A module-local name: see `F` in ./state.
const F = frameState;

/** A name waits for its mark: it fades in once the first open has nearly set its concept down. */
function nameLanded(id: string): number {
  return tierNameAlpha(F.input.appearOf(id), FLAT_TIER_TIMING.riseMs);
}

/** How lit the most lit capability of domain `id` is, 0 to 1. O(capabilities of the domain). */
function holdsLit(id: string): number {
  const domain = F.model.domainById.get(id);
  if (!domain || F.attention.focusId === null) return 0;
  let most = 0;
  for (const capabilityId of domain.capabilityIds) {
    const lit = F.settled ? inkUnder(F.attention, capabilityId, 0, 0) : F.motion.litShare(capabilityId);
    if (lit > most) most = lit;
    if (most >= 1) break;
  }
  return most;
}

function loadNameInk(n: PlacedName): void {
  if (n.role === "project" || n.role === "domain" || n.role === "units" || n.role === "orphans" || n.role === "reach") {
    loadInk(n.id);
    const landed = nameLanded(n.id);
    // A domain's title steps back to `ownerTitleInk` while a concept of its own is selected, and its
    // census goes, so the selection's name leads and the hollow ring still says whose it is.
    const back = n.role === "project" || n.role === "orphans" ? 0 : ownerStepBack(n.id);
    const owner = n.role === "units" ? 1 - back : 1 - (1 - F.P.ownerTitleInk) * back;
    scratch[0] = scratch[0]! * owner * (n.role === "units" || n.role === "orphans" ? F.P.restHue * landed : landed);
    // A domain that holds a lit concept keeps its title at the owner's ink, so the person can read where each end lives.
    if (n.role === "domain") scratch[0] = Math.max(scratch[0]!, F.P.ownerTitleInk * holdsLit(n.id) * landed);
    return;
  }
  const input = F.input;
  const attention = F.attention;
  const focus = F.settled ? inkUnder(attention, n.id, F.P.nameSinkInk) : F.motion.ink(n.id, F.P.nameSinkInk, 1);
  const brightened = attention.selected && n.id === input.hoveredNodeId ? 1 : focus;
  const lens = (F.contextMode ? input.contextInkAlphas?.get(n.id) ?? 1 : 1) * (input.lensInk?.(n.id) ?? 1);
  const elementShare = n.role === "element" && attention.lit?.has(n.id) !== true ? F.dotAlpha : 1;
  // A place the lens counts keeps its name while a selection sinks the rest, dimmed like a neighbour.
  const kept = input.lensTails?.has(n.id) === true ? input.lensNameInk ?? 0 : 0;
  scratch[0] = Math.max(brightened * lens * elementShare, kept) * nameLanded(n.id);
}

/** One admitted name, when its concept draws, its box reaches the viewport and its ink shows. */
/**
 * The record of `n`'s drawn ink in this world, one per side of its mark: a name that changes side
 * fades out where it stood and in where it goes, and one that moves along its side glides. O(rows
 * of its concept).
 */
function drawnNameOf(n: PlacedName, wasFocus: boolean): DrawnName {
  let rows = F.names.names.get(n.id);
  if (!rows) F.names.names.set(n.id, (rows = []));
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!;
    if (row.name.role === n.role && row.wasFocus === wasFocus && sideOf(row.name) === sideOf(n)) return row;
  }
  const row: DrawnName = { name: n, wasFocus, alpha: 0, dx: n.dx, dy: n.dy, at: F.now, frame: -1, admitted: -1, offScreen: -1, stepped: -1, glided: -1, glidedAt: F.now, leaving: -1, plated: -1, handed: -1, shown: 0, shownOf: 0, shownAt: 0 };
  rows.push(row);
  return row;
}

/**
 * Moves a name's drawn offset from its mark toward the offset its admission placed it at, at most a
 * `FLAT_MOTION.riseMs` share of the way per ms, so a name moving along its side glides. Once a frame.
 */
function glideName(row: DrawnName): void {
  if (row.glided === F.frame) return;
  const continuing = row.glided === F.frame - 1;
  const stepMs = Math.min(Math.max(0, F.now - row.glidedAt), MARK_STEP_MAX_MS);
  row.glided = F.frame;
  row.glidedAt = F.now;
  const n = row.name;
  // An offset a frame with no finite scale left behind never nears its place: the name takes it at once.
  if (!continuing || F.reducedMotion || !Number.isFinite(row.dx) || !Number.isFinite(row.dy)) {
    row.dx = n.dx;
    row.dy = n.dy;
    return;
  }
  const share = Math.min(1, stepMs / FLAT_MOTION.riseMs);
  row.dx = Math.abs(n.dx - row.dx) < NAME_REST_PX ? n.dx : row.dx + (n.dx - row.dx) * share;
  row.dy = Math.abs(n.dy - row.dy) < NAME_REST_PX ? n.dy : row.dy + (n.dy - row.dy) * share;
  if (row.dx !== n.dx || row.dy !== n.dy) F.lagging = true;
}

/**
 * The ink a name draws this frame: its target approached from what the frame before drew, at most
 * full ink per `FLAT_MOTION.riseMs` arriving and per `exitMs` leaving. A name the frame before did
 * not draw starts from nothing, unless it was admitted off screen then (a pan brought it on
 * screen); reduced motion and the map's first frame take the target at once.
 */
function drawnNameInk(row: DrawnName, target: number): number {
  // A name planned twice in one frame draws the ink its first plan stepped to.
  if (row.stepped === F.frame) return row.alpha;
  row.stepped = F.frame;
  let alpha = target;
  if (!F.reducedMotion && F.frame > 1) {
    const continuing = row.frame === F.frame - 1;
    if (continuing || row.offScreen !== F.frame - 1) {
      const from = continuing ? row.alpha : 0;
      const stepMs = continuing ? Math.min(Math.max(0, F.now - row.at), MARK_STEP_MAX_MS) : ARRIVAL_STEP_MS;
      alpha = inkToward(from, target, stepMs);
    }
  }
  if (alpha !== target) F.lagging = true;
  if (target === 0 && alpha > DRAWN_INK) row.leaving = F.frame;
  row.alpha = alpha;
  row.at = F.now;
  if (alpha > 0) {
    row.frame = F.frame;
    F.names.namesNow.push(row);
  }
  return alpha;
}

export function planName(n: PlacedName, alphas: ReadonlyMap<string, number>, share: number, wasFocus: boolean): void {
  const row = drawnNameOf(n, wasFocus);
  row.admitted = F.frame;
  row.name = n;
  placeName(row, alphas, share, false);
}

/** Widens the selection's name block on screen by one of its rows, anchored at `x`, `y`. */
function noteSelectedName(x: number, y: number, box: { minX: number; minY: number; maxX: number; maxY: number }): void {
  const b = F.selectedNameBox;
  if (b === null) {
    F.selectedNameBox = { minX: x + box.minX, minY: y + box.minY, maxX: x + box.maxX, maxY: y + box.maxY };
    return;
  }
  b.minX = Math.min(b.minX, x + box.minX);
  b.minY = Math.min(b.minY, y + box.minY);
  b.maxX = Math.max(b.maxX, x + box.maxX);
  b.maxY = Math.max(b.maxY, y + box.maxY);
}

/** Whether `row` begins to rise this frame: the frame before did not draw it, or drew it on its way out. */
function beginsToRise(row: DrawnName | undefined): boolean {
  return row === undefined || row.frame !== F.frame - 1 || row.leaving === F.frame - 1;
}

/** Whether the frame before drew `row` on its plate. */
function drewPlated(row: DrawnName): boolean {
  return row.plated === F.frame - 1 && row.frame === F.frame - 1;
}

/** Whether `id` is a capability of the domain star this frame opens. O(1). */
function inOpenDomainStar(id: string): boolean {
  const focused = F.input.focusedNodeId;
  return F.starNow && focused !== null && F.model.domainById.has(focused) && F.model.capabilityById.has(id) && F.model.domainOf.get(id) === focused;
}

/**
 * Whether a name admission left unplated takes its plate over the dots as drawn now: admission judges a
 * step's dots at their opened size, so a plated name keeps it until every dot stands its pad clear, and
 * an open star's member and the domain a selection lights take it wherever one crosses them. O(the marks near it).
 */
function platedOverDots(row: DrawnName, x: number, y: number): boolean {
  const n = row.name;
  if (drewPlated(row)) return onGrownDot(n, x, y, ROOM_GONE_PX + F.P.namePadPx);
  const holdsOverDots = n.role === "domain" ? F.attention.selected && F.attention.lit?.has(n.id) === true : n.role === "capability" && inOpenDomainStar(n.id);
  return holdsOverDots && onGrownDot(n, x, y);
}

/** Plans a name's mark at the ink it draws this frame; `fading` names one no longer admitted, its ink running out. */
export function placeName(row: DrawnName, alphas: ReadonlyMap<string, number>, share: number, fading: boolean): void {
  const n = row.name;
  const wasFocus = row.wasFocus;
  const at = screenAt(n.id);
  if (!at || alphas.get(n.id) === 0) return;
  if (at.x + n.box.maxX < 0 || at.x + n.box.minX > F.W || at.y + n.box.maxY < 0 || at.y + n.box.minY > F.H) {
    if (!fading) row.offScreen = F.frame;
    return;
  }
  let target = 0;
  let room = 1;
  let backed = n.backed === true;
  if (!fading) {
    loadNameInk(n);
    target = scratch[0]! * share * (1 - exitedShare(n.id));
  }
  glideName(row);
  if (!fading && F.attention.selected && n.id === F.attention.focusId && n.id === F.selectedId) noteSelectedName(at.x + row.dx - n.dx, at.y + row.dy - n.dy, n.box);
  // A name arrives only where it is clear and leaves at full pace where it is not. The selection's name
  // gives way only to a disc drawn past its resting radius: names below it give way to it, and its plate covers dots.
  if (target > DRAWN_INK && grownMarks.size > 0 && !endsLensLine(n.id)) {
    const held = ofSelectionsName(n);
    const fromX = at.x + row.dx - n.dx;
    const fromY = at.y + row.dy - n.dy;
    if (!held && !backed) backed = platedOverDots(row, fromX, fromY);
    room = nameClear(n, at, fromX, fromY, held, beginsToRise(row), backed) ? 1 : 0;
    // The selection's name stays put while its star's dots and the discs beside it move out past it, so it draws on its plate while one crosses it.
    if (held && !backed) backed = n.id === F.selectedId ? onMark(n, fromX, fromY) : onGrownDot(n, fromX, fromY);
    target *= room;
  }
  if (target <= DRAWN_INK) target = 0;
  // A lit name draws on its plate while a lit line runs under it, as admission backs one it places across a line.
  else if (!backed && F.attention.lit?.has(n.id) === true) backed = onLitLine(n, at.x + row.dx - n.dx, at.y + row.dy - n.dy);
  // A name on its way out keeps the plate it drew the frame before while its ink runs out.
  if (target === 0 && !backed) backed = drewPlated(row);
  const ink = drawnNameInk(row, target);
  if (ink <= DRAWN_INK) return;
  if (backed) row.plated = F.frame;
  const { P, attention } = F;
  const inks = F.tokens.inks;
  const childSelected = n.role === "domain" && attention.selected && attention.focusId !== n.id && F.model.domainOf.get(attention.focusId ?? "") === n.id;
  const strong = (n.role === "domain" && !childSelected) || n.role === "project" || ((n.role === "capability" || n.role === "element") && (wasFocus || n.id === attention.focusId));
  const color = strong ? inks.nameStrong : inks.name;
  const mark = names.take();
  mark.name = n;
  const x = at.x + row.dx;
  const y = at.y + row.dy;
  // A domain's census sits under its title among the same spokes, so it takes the title's knockout.
  const halo = n.role === "domain" || n.role === "units" ? P.domainNameHaloPx : P.nameHaloPx;
  if (mark.x !== x) mark.x = x;
  if (mark.y !== y) mark.y = y;
  if (mark.ink !== ink) mark.ink = ink;
  if (mark.room !== room) mark.room = room;
  mark.fading = fading;
  mark.backed = backed;
  mark.color = color;
  if (mark.halo !== halo) mark.halo = halo;
  const markR = n.leader ? (n.role === "element" ? dotRadius(n.id) : discRadius(n.id)) : 0;
  if (mark.markR !== markR) mark.markR = markR;
  L.names.add(mark);
}

/** Two rows of one name this many px apart, or more, read as two names; nearer, as one that changes weight. */
const APART_PX = 3;

/** The share of its ink `own` may show beside the other rows of its name drawn this frame: how far it outweighs the one it stands apart from. O(rows). */
function handoverShare(own: DrawnName, rows: readonly DrawnName[]): number {
  const n = own.name;
  let share = 1;
  for (let k = 0; k < rows.length; k += 1) {
    const other = rows[k]!;
    if (other === own || other.frame !== F.frame || other.name.role !== n.role || other.name.text !== n.text || other.alpha <= DRAWN_INK) continue;
    const apartX = own.dx - n.dx + n.box.minX - (other.dx - other.name.dx + other.name.box.minX);
    const distance = Math.hypot(apartX, own.dy - other.dy);
    // A frame whose scale is no number leaves no distance to judge by: the rows cross-fade as they stand.
    const apart = Number.isFinite(distance) ? Math.min(1, distance / APART_PX) : 0;
    const lead = Math.max(0, (own.alpha - other.alpha) / (own.alpha + other.alpha));
    share *= 1 - (1 - lead) * apart;
  }
  return share;
}

/**
 * Lets a name that changes side, or gives up its selected size, be read in one place at a time: the row
 * it leaves is all but gone before the row it takes begins. Only the ink painted changes, at the pace a
 * name fades, never the rows' own clocks: no name waits for another in the plan, so the map draws where
 * it did. A row whose own ink falls takes the painted ink down with it, by the same share.
 * O(names drawn × rows of a concept).
 */
export function handOverNames(): void {
  let kept = 0;
  for (let i = 0; i < L.names.size; i += 1) {
    const mark = L.names.items[i]!;
    const rows = F.names.names.get(mark.name.id);
    for (let k = 0; rows && k < rows.length; k += 1) {
      const row = rows[k]!;
      if (row.name !== mark.name || row.alpha !== mark.ink) continue;
      const before = row.handed === F.frame - 1;
      const follows = !before || row.shown === row.shownOf;
      const target = row.alpha * (rows.length > 1 ? handoverShare(row, rows) : 1);
      let shown = target;
      if (!F.reducedMotion && !(follows && target === row.alpha)) {
        const from = before ? row.shown : 0;
        shown = inkToward(from, target, before ? Math.min(Math.max(0, F.now - row.shownAt), MARK_STEP_MAX_MS) : ARRIVAL_STEP_MS);
        if (before && row.alpha < row.shownOf) shown = Math.min(shown, (from * row.alpha) / row.shownOf);
        shown = Math.min(shown, row.alpha);
      }
      if (shown !== row.alpha && row.alpha > DRAWN_INK) F.lagging = true;
      row.handed = F.frame;
      row.shown = shown;
      row.shownOf = row.alpha;
      row.shownAt = F.now;
      if (mark.ink !== shown) mark.ink = shown;
      break;
    }
    if (mark.ink > DRAWN_INK) L.names.items[kept++] = mark;
  }
  L.names.size = kept;
}

/** Whether a lens draws a line to `id`: its name keeps its place whatever is pointed at, and every other name but the pointed one gives way to the line. */
export function endsLensLine(id: string): boolean {
  return F.input.lensNameSides !== undefined && F.input.lensTails?.has(id) === true;
}

const TITLE_ROLES: ReadonlySet<PlacedName["role"]> = new Set(["project", "domain", "orphans"]);

/**
 * Titles and the names a lit picture asks for (the selection and its lines' far ends) hold their place
 * over marks, as admission placed them; a far end's name still gives way to a higher-ranked name, and a
 * census or reach row is a caption that gives way like any name.
 */
function holdsPlace(n: PlacedName): boolean {
  return TITLE_ROLES.has(n.role) || ((n.role === "capability" || n.role === "element") && F.attention.named.has(n.id));
}

export const NAME_RANKS = 5;
export const nameRanks: number[] = [];
/**
 * This frame's admitted names, each on the side it draws: an open star's member may trade its side for
 * one inside the free map, clear of chrome and of every other name drawn now or the frame before.
 */
export const plannedNames: PlacedName[] = [];
/** Whether each of `plannedNames` draws this frame. */
export const plannedShows: boolean[] = [];

/** Whether `n` is a row of the selection's name, whose reach row is part of it; a domain's census and reach rows are captions that give way. */
function ofSelectionsName(n: PlacedName): boolean {
  return n.id === F.attention.focusId && (!CAPTION_ROWS.has(n.role) || !F.model.domainById.has(n.id));
}

/** Which names win where two would cross: places held, then names the lit picture asks for, capabilities, elements, and captions last. */
export function nameRank(n: PlacedName): number {
  if (ofSelectionsName(n)) return 0;
  if (holdsPlace(n)) return TITLE_ROLES.has(n.role) ? 0 : 1;
  if (n.role !== "capability" && n.role !== "element") return 4;
  return n.role === "capability" ? 2 : 3;
}

/** Whether a concept's block of names may draw: its concept is not placed this frame, it is the selection, or every line clears the chrome. */
export function blockShows(list: readonly PlacedName[], from: number, to: number, chrome: readonly Box[], selectedId: string | null): boolean {
  const at = screenAt(list[from]!.id);
  return !at || nameBlockDraws(list, from, to, at.x, at.y, chrome, selectedId);
}

/** Whether one of the lens's lines runs through the words of the title a block starts with. O(lines). */
export function isTitleUnderLine(title: PlacedName): boolean {
  return TITLE_ROLES.has(title.role) && isUnderLine(title);
}

function isUnderLine({ id, box }: PlacedName): boolean {
  const paths = F.input.lensLinePaths;
  if (paths === undefined) return false;
  const at = screenAt(id);
  if (!at) return false;
  const words = { minX: at.x + box.minX, maxX: at.x + box.maxX, minY: at.y + box.minY, maxY: at.y + box.maxY };
  return paths.some((path) => arcCrossesBox(path, words));
}

/** Whether the words of `n` meet the disc of another domain or of a line's end. A dim concept's they may cover, as a title does anywhere. O(discs). */
function meetsMarkedDisc({ id, box }: PlacedName): boolean {
  const at = screenAt(id);
  if (!at) return false;
  const [minX, maxX, minY, maxY] = [at.x + box.minX, at.x + box.maxX, at.y + box.minY, at.y + box.maxY];
  return [L.domains, L.discs].some((list) => {
    for (let i = 0; i < list.size; i += 1) {
      const { id: of, x, y, r } = list.items[i]!;
      if (of !== id && (list === L.domains || endsLensLine(of)) && Math.hypot(Math.max(minX - x, 0, x - maxX), Math.max(minY - y, 0, y - maxY)) < r) return true;
    }
    return false;
  });
}

/** Whether the words of two names drawn now meet. */
function wordsMeet(one: PlacedName, other: PlacedName): boolean {
  const [at, by] = [screenAt(one.id), screenAt(other.id)];
  if (!at || !by) return false;
  const [a, b] = [one.box, other.box];
  return at.x + a.minX < by.x + b.maxX && by.x + b.minX < at.x + a.maxX && at.y + a.minY < by.y + b.maxY && by.y + b.minY < at.y + a.maxY;
}

/**
 * Stands the title block at `from`..`to` of `planned`, which a line of the lens runs through, across its disc, and
 * takes away the dim concept names it meets there. It goes only where a line, the chrome, a domain's disc, another
 * title or a line's end is in its way there too. O(lines + discs + names).
 */
export function standAcrossDisc(from: number, to: number, planned: PlacedName[], shows: boolean[], chrome: readonly Box[]): void {
  const block = blockAbove(planned.slice(from, to));
  if (block.some(isUnderLine) || !blockShows(block, 0, block.length, chrome, null) || block.some(meetsMarkedDisc)) return;
  const met: number[] = [];
  for (let i = 0; i < planned.length; i += 1) {
    const other = planned[i]!;
    if (!shows[i] || other.id === block[0]!.id || !block.some((n) => wordsMeet(n, other))) continue;
    if ((other.role !== "capability" && other.role !== "element") || endsLensLine(other.id)) return;
    met.push(i);
  }
  for (const i of met) shows[i] = false;
  for (let i = from; i < to; i += 1) {
    planned[i] = block[i - from]!;
    shows[i] = true;
  }
}

/** Whether every line of a block stands inside the free map by the frame margin, as a framed star does. O(block). */
function blockInsideFree(list: readonly PlacedName[], from: number, to: number): boolean {
  const at = screenAt(list[from]!.id);
  if (!at) return true;
  const f = F.input.freeRect;
  const m = F.P.frameMarginPx;
  const pad = F.P.namePadPx;
  for (let i = from; i < to; i += 1) {
    const b = list[i]!.box;
    if (at.x + b.minX + pad < f.minX + m || at.x + b.maxX - pad > f.maxX - m || at.y + b.minY + pad < f.minY + m || at.y + b.maxY - pad > f.maxY - m) return false;
  }
  return true;
}

/** Whether an opened domain star's member block may draw: clear of the chrome and inside the free map. */
export function memberBlockShows(list: readonly PlacedName[], from: number, to: number, chrome: readonly Box[]): boolean {
  return blockShows(list, from, to, chrome, null) && blockInsideFree(list, from, to);
}

/**
 * Whether an edge tag gives way to `id`'s name, and not the name to the tag: a name the lit picture
 * asks for, or the title of the domain that holds the selection, while its concept is on the free map. O(1).
 */
export function keepsOffTags(id: string): boolean {
  const { named, focusId, selected } = F.attention;
  return (named.has(id) || (selected && focusId !== null && F.model.domainOf.get(focusId) === id)) && !endGone(id);
}

const keepDisc = ({ x, y }: Point, r: number) => addLitBox(x - r, x + r, y - r, y + r);

/**
 * Hands the edge tags what they keep clear of: the selection's name block where it draws this frame
 * and where it is still leaving a side, every other lit name that shows with its disc, its domain's
 * title, which says whose it is, and the selection's disc in its ring. An end gone from the free map is left out: its name gives way to the
 * tags. O(names admitted).
 */
export function noteLitNames(list: readonly PlacedName[], chrome: readonly Box[], selectedId: string | null): void {
  const { focusId } = F.attention;
  if (focusId === null) return;
  for (let from = 0; from < list.length;) {
    const { id } = list[from]!;
    const end = nameBlockEnd(list, from);
    const at = keepsOffTags(id) ? screenAt(id) : undefined;
    if (at && id !== focusId) keepDisc(at, discRadius(id));
    if (at && blockShows(list, from, end, chrome, selectedId)) {
      for (let i = from; i < end; i += 1) {
        const n = list[i]!;
        const row = drawnNameOf(n, false);
        // A name the frame before kept out, for want of room, takes none from a tag.
        if (id !== focusId && row.admitted === F.frame - 1 && row.frame !== F.frame - 1) continue;
        // Where the frame before drew it on a fallback place of the same side, that is the one it keeps:
        // gliding it here toward admission's place, and to the fallback again when it plans, never ends.
        if (row.frame !== F.frame - 1 || (row.name.dx === n.dx && row.name.dy === n.dy)) {
          row.name = n;
          glideName(row);
        }
        const { box, dx, dy } = row.name;
        const x = at.x + row.dx - dx;
        const y = at.y + row.dy - dy;
        if (id === focusId) addOwnName(x + box.minX, x + box.maxX, y + box.minY, y + box.maxY, false);
        else addLitBox(x + box.minX, x + box.maxX, y + box.minY, y + box.maxY);
      }
    }
    from = end;
  }
  const at = screenAt(focusId);
  if (!at) return;
  keepDisc(at, discRadius(focusId) + (F.attention.selected ? F.P.selectedRingGapPx + F.P.selectedRingPx : 0));
  const rows = F.names.names.get(focusId);
  if (rows) for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!;
    if (row.glided === F.frame || row.frame !== F.frame - 1 || row.alpha <= DRAWN_INK) continue;
    const { name } = row;
    const x = at.x + row.dx - name.dx;
    const y = at.y + row.dy - name.dy;
    addOwnName(x + name.box.minX, x + name.box.maxX, y + name.box.minY, y + name.box.maxY, true);
  }
}

/** Each fallback side drawn on its plate, made once per side: its plate covers the grown dots it stands on. */
const backedSides = new WeakMap<PlacedName, PlacedName>();

/** Whether `n` is a capability's or an element's name, not a title or a caption row. */
const isOwnName = (n: PlacedName) => n.role === "capability" || n.role === "element";

/** Whether this frame already draws a name for `id` that is clear where it stands. O(names drawn). */
function namedNow(id: string): boolean {
  for (let i = 0; i < L.names.size; i += 1) {
    const m = L.names.items[i]!;
    if (m.name.id === id && isOwnName(m.name) && !m.fading && m.room === 1) return true;
  }
  return false;
}

/**
 * Names each opened star member this frame left unnamed, and each capability in `underChrome` (its
 * own side ran under chrome), on the first of its fallback sides that
 * stands inside the free map, clear of the chrome and, where the frame draws it, of every disc, grown
 * dot (or on its plate) and name drawn before it. Admission holds names apart across a whole zoom
 * step; at rest the frame knows the one scale, so a rim member keeps a name its step ruled out. It
 * runs after every admitted name, so it never takes a place one of them holds. Each member the frame
 * before drew first keeps the place it was going to, or another on that side, where one still fits;
 * then every row a member drew and no longer draws fades where the names after it see it; then the
 * members whose side no longer fits, and after them the members the frame before left unnamed, take
 * the first side that fits. So no member takes a place another still holds, a member that changes side cross-fades
 * between its own two rows, and two members that want one place hand it over, one fading out before
 * the other fades in, rather than cross-fading over each other while the camera moves.
 * O(unnamed members × fallbacks × (discs + grown dots + names drawn)).
 */
export function planNameFallbacks(fallbacks: ReadonlyMap<string, readonly PlacedName[]>, alphas: ReadonlyMap<string, number>, chrome: readonly Box[], starId: string | null, underChrome: ReadonlySet<string>): void {
  let ids = fallbackIds.get(fallbacks);
  if (!ids) fallbackIds.set(fallbacks, (ids = [...fallbacks.keys()]));
  if (fallbackStates.length < ids.length) fallbackStates = new Uint8Array(ids.length * 2);
  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i]!;
    const at = screenAt(id);
    const asks = underChrome.has(id) || (F.attention.selected && F.attention.named.has(id)) || (starId !== null && F.model.domainOf.get(id) === starId);
    if (!asks || !at || alphas.get(id) === 0 || namedNow(id)) {
      fallbackStates[i] = FALLBACK_DONE;
      continue;
    }
    const row = rowDrawnLastFrame(id);
    if (row === null) {
      fallbackStates[i] = FALLBACK_NEW;
      continue;
    }
    const sides = fallbacks.get(id)!;
    const drew = sideOf(row.name);
    // The place it holds comes before another on that side: a name gliding to the other crosses what
    // stands between, loses its ink there and comes back where it was, frame after frame.
    const stands = placeHeld(sides, row.name);
    let kept = stands >= 0 && planFallback(sides, stands, at, alphas, chrome);
    for (let k = 0; k < sides.length && !kept; k += 1) if (k !== stands && sideOf(sides[k]!) === drew) kept = planFallback(sides, k, at, alphas, chrome);
    fallbackStates[i] = kept ? FALLBACK_DONE : FALLBACK_MOVING;
  }
  for (let i = 0; i < ids.length; i += 1) fadeLeftRows(ids[i]!, alphas);
  for (let state = FALLBACK_MOVING; state <= FALLBACK_NEW; state += 1) {
    for (let i = 0; i < ids.length; i += 1) {
      if (fallbackStates[i] !== state) continue;
      const id = ids[i]!;
      const at = screenAt(id)!;
      const sides = fallbacks.get(id)!;
      for (let k = 0; k < sides.length; k += 1) if (planFallback(sides, k, at, alphas, chrome)) break;
    }
  }
}

/** Which of `places` a name drawn as `was` holds: the nearest on its side of the mark, whose radius may have grown since; -1 for none. O(places). */
function placeHeld(places: readonly PlacedName[], was: PlacedName): number {
  let held = -1;
  let least = Infinity;
  for (let k = 0; k < places.length; k += 1) {
    const p = places[k]!;
    const apart = Math.abs(p.dx - was.dx) + Math.abs(p.dy - was.dy);
    if (sideOf(p) === sideOf(was) && apart < least) [held, least] = [k, apart];
  }
  return held;
}

/**
 * Which of a member's alternates its name holds since the frame before, tried before the best of them;
 * -1 for none, or for one on a backing: a star opening may have put it over a line it can now leave.
 * O(alternates + rows of the member).
 */
export function alternateHeld(id: string, alternates: readonly PlacedName[]): number {
  const row = rowDrawnLastFrame(id);
  const held = row === null ? -1 : placeHeld(alternates, row.name);
  return held < 0 || alternates[held]!.backed === true ? -1 : held;
}

/**
 * Whether a lit picture names `own`'s concept on a fallback place that still shows, which it keeps
 * though its own side has come out from under the chrome. At rest every name goes back to its own
 * side, so none holds the ground another needs. O(fallbacks + rows of the concept).
 */
export function standsOnFallback(own: PlacedName, fallbacks: readonly PlacedName[] | undefined, chrome: readonly Box[]): boolean {
  const row = fallbacks === undefined || F.attention.lit === null ? null : rowDrawnLastFrame(own.id);
  if (row === null || row.admitted !== F.frame - 1 || sideOf(row.name) === sideOf(own)) return false;
  const held = placeHeld(fallbacks!, row.name);
  return held >= 0 && memberBlockShows(fallbacks!, held, held + 1, chrome);
}

/** Where a member stands in the fallback pass: named, or about to take a side because its own no longer fits, or because it had none. */
const FALLBACK_DONE = 0;
const FALLBACK_MOVING = 1;
const FALLBACK_NEW = 2;
let fallbackStates = new Uint8Array(0);

/** Each admission's fallback members in order, listed once so a frame walks them without allocating. */
const fallbackIds = new WeakMap<ReadonlyMap<string, readonly PlacedName[]>, readonly string[]>();

/** Whether `row` is a member's capability name the frame before drew with ink. */
function drewLastFrame(row: DrawnName): boolean {
  return isOwnName(row.name) && !row.wasFocus && row.frame === F.frame - 1 && row.alpha > DRAWN_INK;
}

/**
 * The row a member's capability name was drawn in on the frame before, null when none was: the one
 * that frame admitted with room, the side the member was going to, before one it was leaving, which
 * its own side is too while another name crowds it. O(rows of the member).
 */
function rowDrawnLastFrame(id: string): DrawnName | null {
  const rows = F.names.names.get(id);
  if (!rows) return null;
  let drawn: DrawnName | null = null;
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!;
    if (!drewLastFrame(row)) continue;
    if (row.admitted === F.frame - 1 && row.leaving !== F.frame - 1) return row;
    if (drawn === null || (row.admitted === F.frame - 1 && drawn.admitted !== F.frame - 1)) drawn = row;
  }
  return drawn;
}

/** Places each row of a member's capability name the frame before drew and this frame does not, fading. O(rows of the member). */
function fadeLeftRows(id: string, alphas: ReadonlyMap<string, number>): void {
  const rows = F.names.names.get(id);
  if (!rows) return;
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!;
    if (drewLastFrame(row) && row.admitted !== F.frame) placeName(row, alphas, 1, true);
  }
}

/** The row of `n`'s side of its mark, undefined before a name of its role first plans there. O(rows of its concept). */
function sideRow(n: PlacedName): DrawnName | undefined {
  const rows = F.names.names.get(n.id);
  if (!rows) return undefined;
  const side = sideOf(n);
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!;
    if (row.name.role === n.role && !row.wasFocus && sideOf(row.name) === side) return row;
  }
  return undefined;
}

/** Whether this frame already drew the row of `n`'s side, fading out: a member takes back no side in the frame it leaves it. O(rows of its concept). */
function steppedNow(n: PlacedName): boolean {
  return sideRow(n)?.stepped === F.frame;
}

/** Plans a member's fallback side `k` where it stands inside the free map and clear of what the frame drew before it. */
function planFallback(sides: readonly PlacedName[], k: number, at: Point, alphas: ReadonlyMap<string, number>, chrome: readonly Box[]): boolean {
  if (steppedNow(sides[k]!) || !memberBlockShows(sides, k, k + 1, chrome)) return false;
  let side = sides[k]!;
  if (onGrownDot(side, at.x, at.y) || (F.attention.selected && F.attention.named.has(side.id))) {
    let plated = backedSides.get(side);
    if (!plated) backedSides.set(side, (plated = { ...side, backed: true }));
    side = plated;
  }
  if (!nameClear(side, at, at.x, at.y, false, beginsToRise(sideRow(side)))) return false;
  planName(side, alphas, 1, false);
  return true;
}
