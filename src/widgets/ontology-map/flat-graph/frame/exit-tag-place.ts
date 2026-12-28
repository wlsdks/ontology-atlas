import type { Box } from "../../dial/dial-shapes";
import { labelFontFamily } from "../../render/labels";
import { FLAT_MOTION } from "../motion";
import { font } from "../names/titles";
import type { ExitTag } from "./exit-tags";
import { screenAt } from "./place";
import { type DrawnTag, F as frameState, MARK_STEP_MAX_MS, NAME_REST_PX, setBox } from "./state";

// A module-local name: see `F` in ./state.
const F = frameState;

type TagEdge = ExitTag["edge"];

/** Air between a tag and the free map's edge, px. */
export const EDGE_AIR_PX = 10;
/** The least run, px, a line keeps from the selection's rim to its tag. */
export const LINE_LEAST_PX = 24;
/** Air a tag's plate keeps from a name, px. */
const NAME_AIR_PX = 4;
/** How near its row the selection's name comes before a tag starts to make room for it, px, where its edge has room. */
const LEAD_PX = 48;
/** What standing across the name from where its line starts costs a tag, px of move: the line would run through the name. */
const FAR_SIDE_PX = 48;
/** What leaving the side of a name it last stood on costs a tag, px of move, so it never flickers between two. */
const SIDE_HOLD_PX = 16;
/** How fast a tag moves along its edge of its own accord, px per ms, past what the camera moved. */
const TAG_PX_PER_MS = 0.9;
/** A tag whose edge moves further than this in one frame, px, is at a new place: a panel opened or closed. */
const NEW_PLACE_PX = 64;
/** Nearer than this to the end of a closed span, px, a tag is clear of it. */
const CLEAR_PX = 1e-6;

const emptyBox = (): Box => ({ minX: 0, maxX: 0, minY: 0, maxY: 0 });

/** The selection's name block this frame, title and caption as one box, and the one a name changing side still draws. */
const own = emptyBox();
let ownShown = false;
const leaving = emptyBox();
let ownLeaves = false;
/** The other lit names and the selection's disc, then the tags already set down. */
const lit: Box[] = [];
let litCount = 0;

export function restartTagObstacles(): void {
  ownShown = false;
  ownLeaves = false;
  litCount = 0;
}

function widen(box: Box, first: boolean, minX: number, maxX: number, minY: number, maxY: number): void {
  if (first) setBox(box, minX, maxX, minY, maxY);
  else setBox(box, Math.min(box.minX, minX), Math.max(box.maxX, maxX), Math.min(box.minY, minY), Math.max(box.maxY, maxY));
}

/** Adds a line of the selection's name block, `going` on a side the name is leaving. O(1). */
export function addOwnName(minX: number, maxX: number, minY: number, maxY: number, going: boolean): void {
  if (going) {
    widen(leaving, !ownLeaves, minX, maxX, minY, maxY);
    ownLeaves = true;
    return;
  }
  widen(own, !ownShown, minX, maxX, minY, maxY);
  ownShown = true;
}

/** Adds a box tags keep clear of. O(1). */
export function addLitBox(minX: number, maxX: number, minY: number, maxY: number): void {
  if (maxX < 0 || maxY < 0 || minX > F.W || minY > F.H) return;
  setBox(lit[litCount] ?? (lit[litCount] = emptyBox()), minX, maxX, minY, maxY);
  litCount += 1;
}

/** Whether `edge` runs down the map, so its tags move up and down. */
const isSide = (edge: TagEdge) => edge === "left" || edge === "right";

/** The height one tag takes, its plate and the air to the next. */
const rowPx = () => F.P.capNamePx + F.P.namePadPx * 2 + 2;
/** Half a tag's plate, top to bottom. */
const halfPlate = () => F.P.capNamePx / 2 + F.P.backingPadYPx;
/** Half of its edge a tag takes, with its share of the air to the next. */
const halfRun = (tag: ExitTag) => (isSide(tag.edge) ? rowPx() / 2 : tag.w / 2 + F.P.backingPadXPx + EDGE_AIR_PX / 2);

const words: Record<TagEdge, Map<string, { label: string; w: number }>> = { left: new Map(), right: new Map(), top: new Map(), bottom: new Map() };
let wordsFont = "";

/** Sets a tag on `edge`, its arrow on that edge's side; words are measured once per name, edge and font. O(1). */
export function setTagEdge(tag: ExitTag, edge: TagEdge): void {
  const tagFont = font(500, F.P.capNamePx, labelFontFamily());
  if (wordsFont !== tagFont) {
    wordsFont = tagFont;
    for (const key in words) words[key as TagEdge].clear();
  }
  let word = words[edge].get(tag.text);
  if (word === undefined) {
    const { text } = tag;
    const label = edge === "left" ? `← ${text}` : edge === "right" ? `${text} →` : edge === "top" ? `↑ ${text}` : `↓ ${text}`;
    const ctx = F.input.ctx;
    ctx.save();
    ctx.font = tagFont;
    words[edge].set(text, (word = { label, w: ctx.measureText(label).width }));
    ctx.restore();
  }
  tag.edge = edge;
  tag.label = word.label;
  tag.w = word.w;
}

/** The left of a tag's words. */
export const tagLeft = (tag: ExitTag) => (tag.edge === "left" ? tag.x : tag.edge === "right" ? tag.x - tag.w : tag.x - tag.w / 2);

/**
 * The lowest bottom of the chrome above the free map between `x0` and `x1`, so a top tag sits the
 * same air under the toolbar as a side tag sits inside its panel; 0 with no chrome there. O(obstacles).
 */
function chromeBottom(x0: number, x1: number, freeTop: number): number {
  let bottom = 0;
  const chrome = F.input.nameObstacles;
  if (chrome) for (let i = 0; i < chrome.length; i += 1) {
    const box = chrome[i]!;
    if (box.maxX > x0 && box.minX < x1 && box.maxY <= freeTop) bottom = Math.max(bottom, box.maxY);
  }
  return bottom;
}

/** Stands a tag `at` along its edge, its arrow's end the edge's air in from it. */
export function standTag(tag: ExitTag, at: number): void {
  const r = F.input.freeRect;
  const { edge } = tag;
  tag.at = at;
  tag.x = edge === "left" ? r.minX + EDGE_AIR_PX : edge === "right" ? r.maxX - EDGE_AIR_PX : at;
  tag.y = edge === "top" ? chromeBottom(at - tag.w / 2, at + tag.w / 2, r.minY) + EDGE_AIR_PX + rowPx() / 2 : edge === "bottom" ? r.maxY - EDGE_AIR_PX : at;
}

/** Sets `out` to the plate `tag` draws on. O(1). */
export function plateOf(tag: ExitTag, out: Box): Box {
  const left = tagLeft(tag);
  const half = halfPlate();
  setBox(out, left - F.P.backingPadXPx, left + tag.w + F.P.backingPadXPx, tag.y - half, tag.y + half);
  return out;
}

const plate = emptyBox();
const meets = (a: Box, b: Box) => a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;

/** How fast the selection, its name with it, moves on screen this frame, px per ms. */
const pace = { x: 0, y: 0 };

/** How far the names move along `edge` while a tag fades, px, so a tag starts to go before its room is gone. */
const drift = (edge: TagEdge) => (isSide(edge) ? pace.y : pace.x) * FLAT_MOTION.exitMs;

/** How far `box` lies inward of the row or column `tag` stands in, past the air between them, px; negative in it. O(1). */
function rowGap(box: Box, tag: ExitTag): number {
  const at = plateOf(tag, plate);
  return (isSide(tag.edge) ? Math.max(box.minX - at.maxX, at.minX - box.maxX) : Math.max(box.minY - at.maxY, at.minY - box.maxY)) - NAME_AIR_PX;
}

/** The span of its edge `closes` found shut to a tag's middle, a slot so the two numbers allocate nothing. */
const shut = new Float64Array(2);

/**
 * Whether `box` shuts part of its edge to `tag`, the part left in `shut`. The selection's name shuts
 * it little by little over the last `lead` px before it reaches the tag's row, so a camera step moves
 * the tag about as far and it stands clear before the name is there. O(1).
 */
function closes(box: Box, tag: ExitTag, lead: number): boolean {
  const side = isSide(tag.edge);
  const off = rowGap(box, tag);
  const share = off <= 0 ? 1 : box === own ? 1 - off / lead : 0;
  if (share <= 0) return false;
  const reach = NAME_AIR_PX + (side ? halfPlate() : tag.w / 2 + F.P.backingPadXPx);
  const from = (side ? box.minY : box.minX) - reach;
  const to = (side ? box.maxY : box.maxX) + reach;
  const open = ((1 - share) * (to - from)) / 2;
  shut[0] = from + open;
  shut[1] = to - open;
  return true;
}

/** The starts and the ends of the spans of its edge shut to a tag, each sorted on its own, the rest of both infinite. */
let starts = new Float64Array(32);
let ends = new Float64Array(32);

/**
 * Leaves in `shut` the nearest clear places to `at` on either side along a tag's edge, both of them `at`
 * where that is clear. Sorted apart, the spans part wherever the next start lies past as many ends.
 * O(n log n) in the n slots of the buffer, 32 or up to twice the most names a frame has lit.
 */
function clearRound(tag: ExitTag, at: number, lead: number): void {
  if (starts.length < litCount + 2) {
    starts = new Float64Array((litCount + 2) * 2);
    ends = new Float64Array((litCount + 2) * 2);
  }
  let k = 0;
  for (let i = ownShown ? -1 : 0; i < litCount; i += 1) {
    if (!closes(i < 0 ? own : lit[i]!, tag, lead)) continue;
    starts[k] = shut[0]!;
    ends[k] = shut[1]!;
    k += 1;
  }
  // Sorted whole, not to k: a view of the first k would be allocated on every call.
  starts.fill(Infinity, k).sort();
  ends.fill(Infinity, k).sort();
  shut[0] = at;
  shut[1] = at;
  let from = starts[0]!;
  for (let i = 0; i < k && from < at - CLEAR_PX; i += 1) {
    if (starts[i + 1]! < ends[i]! - CLEAR_PX) continue;
    if (at < ends[i]! - CLEAR_PX) {
      shut[0] = from;
      shut[1] = ends[i]!;
      return;
    }
    from = starts[i + 1]!;
  }
}

const edgeFrom = (edge: TagEdge) => (isSide(edge) ? F.input.freeRect.minY : F.input.freeRect.minX);
const edgeTo = (edge: TagEdge) => (isSide(edge) ? F.input.freeRect.maxY : F.input.freeRect.maxX);
/** The first and last place along its edge a tag's middle may take; the edge's own middle where the tag is longer. */
const firstPlace = (tag: ExitTag) => Math.min(edgeFrom(tag.edge) + halfRun(tag), (edgeFrom(tag.edge) + edgeTo(tag.edge)) / 2);
const lastPlace = (tag: ExitTag) => Math.max(edgeTo(tag.edge) - halfRun(tag), (edgeFrom(tag.edge) + edgeTo(tag.edge)) / 2);

/**
 * Which side of the selection's name a tag's line comes from along its edge: -1 before it, 1 past it,
 * 0 where the line starts level with the name or runs to the edge beside it. O(1).
 */
function lineSide(tag: ExitTag): number {
  if (tag.arc === null || !ownShown || !closes(own, tag, LEAD_PX)) return 0;
  const start = tag.fromFocus ? tag.arc.path.a : tag.arc.path.b;
  const { edge } = tag;
  const run = LINE_LEAST_PX;
  const beside = edge === "right" ? start.x + run >= own.maxX : edge === "left" ? start.x - run <= own.minX : edge === "bottom" ? start.y + run >= own.maxY : start.y - run <= own.minY;
  if (beside) return 0;
  const side = isSide(edge);
  const at = side ? start.y : start.x;
  return at < (side ? own.minY : own.minX) ? -1 : at > (side ? own.maxY : own.maxX) ? 1 : 0;
}

/** What the frame before drew of a tag, null where it drew none or had no finite scale to draw it at. */
function drawnBefore(tag: ExitTag): DrawnTag | null {
  const last = tag.arc === null ? undefined : F.names.tags.get(tag.arc.key);
  return last !== undefined && last.frame === F.frame - 1 && last.far === tag.far && Number.isFinite(last.at + last.place + last.x + last.y) ? last : null;
}

/**
 * Where a tag would stand alone on its edge: where its line leaves, or past the names there on the
 * nearer side, the side its line comes from and the side it last stood on counting as nearer. O(`clearRound`).
 */
function wanted(tag: ExitTag): number {
  const first = firstPlace(tag);
  const last = lastPlace(tag);
  const leaves = Math.min(last, Math.max(first, tag.leaves));
  clearRound(tag, leaves, LEAD_PX);
  const before = shut[0]!;
  const past = shut[1]!;
  if (before === past) return leaves;
  const along = drift(tag.edge);
  const shutBefore = before + Math.min(0, along) < first;
  const shutPast = past + Math.max(0, along) > last;
  if (shutBefore && !shutPast) return past;
  if (shutPast && !shutBefore) return before;
  const side = lineSide(tag);
  const drawn = drawnBefore(tag);
  const held = drawn === null || drawn.placeEdge !== tag.edge ? 0 : drawn.place - leaves;
  const costBefore = leaves - before + (side > 0 ? FAR_SIDE_PX : 0) + (held > 0 ? SIDE_HOLD_PX : 0);
  const costPast = past - leaves + (side < 0 ? FAR_SIDE_PX : 0) + (held < 0 ? SIDE_HOLD_PX : 0);
  // With neither side clear this far ahead of the name, it makes what room its edge has.
  return Math.min(last, Math.max(first, costBefore <= costPast ? before : past));
}

/**
 * Whether the selection's name is about to take the whole of a tag's edge: as near its row as the name
 * comes while the tag fades, so the tag has gone once it is there. At rest only the row itself. O(1).
 */
function shutOut(tag: ExitTag): boolean {
  const { edge } = tag;
  const along = drift(edge);
  const toEdge = edge === "right" ? pace.x : edge === "left" ? -pace.x : edge === "bottom" ? pace.y : -pace.y;
  return ownShown && rowGap(own, tag) <= Math.max(0, toEdge) * FLAT_MOTION.exitMs && closes(own, tag, Infinity) && shut[0]! + Math.min(0, along) < firstPlace(tag) && shut[1]! + Math.max(0, along) > lastPlace(tag);
}

/**
 * Gives the tags of one edge, in the order their lines leave by it, a place each: clear of the names
 * and of one another, pushed along the edge and back from its end as a run; one that finds none, or
 * whose end is back on the map, does not fit and takes none. O(tags × `clearRound`).
 */
function placeRun(tags: readonly ExitTag[], from: number, to: number): void {
  let taken = -Infinity;
  for (let i = from; i < to; i += 1) {
    const tag = tags[i]!;
    if (!tag.gone) continue;
    const half = halfRun(tag);
    clearRound(tag, Math.max(wanted(tag), taken + half), 0);
    tag.at = shut[1]!;
    taken = tag.at + half;
  }
  taken = Infinity;
  for (let i = to - 1; i >= from; i -= 1) {
    const tag = tags[i]!;
    const half = halfRun(tag);
    const most = Math.min(lastPlace(tag), taken - half);
    if (tag.at > most) {
      clearRound(tag, most, 0);
      tag.at = shut[0]!;
    }
    tag.fits = tag.gone && tag.at >= firstPlace(tag) - CLEAR_PX && !shutOut(tag);
    if (tag.fits) taken = tag.at - half;
  }
}

/** Whether a tag drawn at `from` would pass over the selection's name on its way to its place. */
function passesName(tag: ExitTag, from: number): boolean {
  if (!ownShown || !closes(own, tag, 0)) return false;
  const middle = (shut[0]! + shut[1]!) / 2;
  return from < middle !== tag.at < middle;
}

/** Whether the plate last read meets one this frame already draws. O(tags). */
function meetsDrawnTag(): boolean {
  for (let i = 0; i < litCount; i += 1) if (meets(plate, lit[i]!)) return true;
  return false;
}

/** How far in a tag was in the frame before for the others to make way for it. */
const KEEPS_FROM = 0.5;

/** Whether `tag` as it stands is clear of the selection's name, also where that name is still leaving a side. */
function offOwnName(tag: ExitTag): boolean {
  plateOf(tag, plate);
  return !(ownShown && meets(plate, own)) && !(ownLeaves && meets(plate, leaving));
}

/** Whether `tag` would stand on a tag this frame already draws were it `at` along its edge. */
function takenAt(tag: ExitTag, at: number): boolean {
  standTag(tag, at);
  plateOf(tag, plate);
  return meetsDrawnTag();
}

const toward = (from: number, to: number, most: number) => from + Math.min(most, Math.max(-most, to - from));

/** Whether `tag`, standing at its place, came by another edge, or by this one before a panel moved it. */
const changesEdge = (tag: ExitTag, before: DrawnTag) =>
  before.edge !== tag.edge || (isSide(tag.edge) ? Math.abs(tag.x - before.x) : Math.abs(tag.y - before.y)) > NEW_PLACE_PX;

/**
 * Stands a tag at its place and reads how it gets there: it leaves where it stood when the place lies
 * across the selection's name, past another tag or on another edge, or when it has none. O(1).
 */
function readMove(tag: ExitTag, passesTag: boolean): void {
  const before = F.reducedMotion ? null : drawnBefore(tag);
  standTag(tag, tag.fits ? tag.at : tag.leaves);
  const drew = before !== null && before.share > 0;
  tag.move = drew && (!tag.fits || passesTag || changesEdge(tag, before) || passesName(tag, before.at)) ? "leaves" : drew && before.share >= KEEPS_FROM ? "keeps" : "comes";
}

/**
 * Moves a tag from what the frame before drew toward its place, along its edge by at most `stepPx`. One
 * that leaves fades out where it stood and in where it goes, and one whose place another tag has yet
 * to leave waits. None is drawn over the selection's name. O(tags).
 */
function settleTag(tag: ExitTag, stepPx: number, stepMs: number): void {
  const { edge, at: place } = tag;
  const full = tag.fits ? 1 : 0;
  const before = F.reducedMotion ? null : drawnBefore(tag);
  const was = before === null ? 0 : before.share;
  const arrives = tag.move !== "leaves";
  const fall = Math.max(0, was - stepMs / FLAT_MOTION.exitMs);
  let share = F.reducedMotion ? full : arrives ? Math.min(full, was + stepMs / FLAT_MOTION.riseMs) : fall;
  if (before !== null && was > 0) {
    if (changesEdge(tag, before)) {
      setTagEdge(tag, before.edge);
      tag.at = before.at;
      tag.x = before.x;
      tag.y = before.y;
    } else {
      // A tag on its way out keeps to its own side of the name, and off the tags that leave with it.
      if (!arrives) clearRound(tag, before.at, LEAD_PX);
      const to = arrives ? place : shut[before.at < place ? 0 : 1]!;
      const next = toward(before.at, Math.min(lastPlace(tag), Math.max(firstPlace(tag), to)), stepPx);
      const waits = arrives && takenAt(tag, next) && takenAt(tag, place) && !takenAt(tag, before.at);
      standTag(tag, waits ? before.at : next);
    }
  }
  if (!F.reducedMotion && share > fall && takenAt(tag, tag.at)) share = fall;
  // Along the top the chrome above a tag sets its row, and that steps from one control to the next.
  if (before !== null && was > 0 && edge === "top" && before.edge === "top") {
    const row = tag.y;
    tag.y = toward(before.y, row, stepPx);
    if (tag.y !== row) F.lagging = true;
  }
  if (share > 0 && !offOwnName(tag)) share = 0;
  // Gone, it waits where it is to come in.
  if (share === 0) {
    if (tag.edge !== edge) setTagEdge(tag, edge);
    standTag(tag, place);
  } else {
    plateOf(tag, plate);
    addLitBox(plate.minX, plate.maxX, plate.minY, plate.maxY);
  }
  // A line runs to its end's disc until its tag first has a place, and a tag between two places keeps it at the edge.
  const runsOn = F.reducedMotion ? 1 - full : toward(before === null ? 1 : before.runsOn, 1 - full, stepMs / FLAT_MOTION.riseMs);
  // A place at the end of its edge is told from the end by rounding alone, which no step ever closes.
  if (!F.reducedMotion && (share !== full || runsOn !== 1 - full || Math.abs(tag.at - place) > NAME_REST_PX || tag.edge !== edge)) F.lagging = true;
  tag.share = share;
  tag.runsOn = runsOn;
  const { key } = tag.arc!;
  let drawn = F.names.tags.get(key);
  if (!drawn) F.names.tags.set(key, (drawn = { far: tag.far, placeEdge: edge, place: 0, edge, at: 0, x: 0, y: 0, share: 0, runsOn: 0, frame: 0 }));
  drawn.far = tag.far;
  drawn.placeEdge = edge;
  // One with no place keeps its turn, so two tags with room for one never trade it back and forth.
  drawn.place = tag.fits ? place : tag.order;
  drawn.edge = tag.edge;
  drawn.at = tag.at;
  drawn.x = tag.x;
  drawn.y = tag.y;
  drawn.share = share;
  drawn.runsOn = runsOn;
  drawn.frame = F.frame;
}

/** The wide tags of the top and bottom edges take their places first: a side's tag clears one at a corner in a row. */
const EDGE_ORDER = { top: 0, bottom: 1, left: 2, right: 3 } as const;
/** Who takes its stand first in a frame: the tags on their way out, then those already in, then those coming. */
const MOVES = ["leaves", "keeps", "comes"] as const;
const comesAfter = (a: ExitTag, b: ExitTag) => (a.edge === b.edge ? a.order > b.order : EDGE_ORDER[a.edge] > EDGE_ORDER[b.edge]);

/**
 * Places the frame's tags, edge by edge in the order their lines leave it, then moves each toward
 * its place from what the frame before drew. O(tags × `clearRound`), a tag
 * being a lit name the map does not show.
 */
export function placeExitTags(tags: ExitTag[]): void {
  for (let i = 0; i < tags.length; i += 1) {
    const tag = tags[i]!;
    const before = drawnBefore(tag);
    // Two lines that leave side by side keep the order their tags drew in until they are a tag apart.
    tag.order = before === null || before.placeEdge !== tag.edge ? tag.leaves : toward(tag.leaves, before.place, halfRun(tag));
    // Set in by hand: the engine's own sort allocates.
    let k = i;
    for (; k > 0 && comesAfter(tags[k - 1]!, tag); k -= 1) tags[k] = tags[k - 1]!;
    tags[k] = tag;
  }
  const focus = F.attention.focusId === null ? undefined : screenAt(F.attention.focusId);
  const seen = F.names.tagFocus;
  const stepMs = Math.min(Math.max(0, F.now - seen.now), MARK_STEP_MAX_MS);
  const movedX = focus !== undefined && seen.frame === F.frame - 1 ? focus.x - seen.x : 0;
  const movedY = focus !== undefined && seen.frame === F.frame - 1 ? focus.y - seen.y : 0;
  const moved = Number.isFinite(movedX + movedY);
  pace.x = moved && stepMs > 0 ? movedX / stepMs : 0;
  pace.y = moved && stepMs > 0 ? movedY / stepMs : 0;
  const stepPx = (moved ? Math.hypot(movedX, movedY) : 0) + stepMs * TAG_PX_PER_MS;
  for (let from = 0; from < tags.length;) {
    const { edge } = tags[from]!;
    let to = from + 1;
    while (to < tags.length && tags[to]!.edge === edge) to += 1;
    placeRun(tags, from, to);
    let furthest = -Infinity;
    for (let i = from; i < to; i += 1) {
      const tag = tags[i]!;
      const before = drawnBefore(tag);
      const drew = before !== null && before.share > 0 && before.edge === edge;
      readMove(tag, drew && before.at < furthest);
      if (drew) furthest = Math.max(furthest, before.at);
      if (!tag.fits) continue;
      plateOf(tag, plate);
      addLitBox(plate.minX, plate.maxX, plate.minY, plate.maxY);
    }
    from = to;
  }
  // The names have been read: from here the boxes are the plates this frame draws, those on their way out first.
  litCount = 0;
  for (let m = 0; m < MOVES.length; m += 1) {
    for (let i = 0; i < tags.length; i += 1) if (tags[i]!.move === MOVES[m]) settleTag(tags[i]!, stepPx, stepMs);
  }
  seen.frame = F.frame;
  seen.now = F.now;
  if (focus !== undefined) {
    seen.x = focus.x;
    seen.y = focus.y;
  }
}
