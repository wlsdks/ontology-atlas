import type { DialChordLight, Point } from "../../dial/dial-shapes";
import { restingLineShare } from "../arrival/arrival-plan";
import { FLAT_LINE_BITS } from "../attention";
import { directItemId, type FlatGraphCluster, type FlatGraphItem } from "../flat-graph-shapes";
import { arcPathInto, graphDiscRadiusPx, litLineTrimsInto, smoothstep, sunk, type RestArc } from "../marks";
import type { GraphMotion } from "../motion";
import { endAtFar } from "./exit-tags";
import { hueOf, loadMarkInk, inkOf, ownerInkShare, ownerStepBack, loadGlowShare, screenOf, fanShare, alongSpoke, screenAt, onScreen, discRadius, dotRadius, segmentOnScreen, lensHidden } from "./place";
import { crowdClear } from "./push-crowd";
import { DOT_ALPHA, DRAWN_INK, ROOM_GONE_PX, ROOM_WHOLE_PX, type Disc, type Segment, type Arc, LINE_KINDS, REST_ARC, type Light, segments, dots, discs, glows, lights, arcMarks, chordPool, alphaCache, frameChords, shownElements, cacheFor, L, F as frameState, movedRoom, scratch } from "./state";

// A module-local name: see `F` in ./state.
const F = frameState;

const FOCUS_GLOW_ALPHA = 0.4;

export function disc(id: string, at: Point, r: number, hue: string, ink: number, focus: boolean, state: Disc["state"]): Disc {
  const d = discs.take();
  d.id = id;
  if (d.x !== at.x) d.x = at.x;
  if (d.y !== at.y) d.y = at.y;
  if (d.r !== r) d.r = r;
  d.hue = hue;
  if (d.ink !== ink) d.ink = ink;
  d.focus = focus;
  d.state = state;
  if (d.hollow !== 0) d.hollow = 0;
  return d;
}

export function light(x: number, y: number, r: number, ink: string, alpha: number): Light {
  const l = lights.take();
  if (l.x !== x) l.x = x;
  if (l.y !== y) l.y = y;
  if (l.r !== r) l.r = r;
  l.ink = ink;
  if (l.alpha !== alpha) l.alpha = alpha;
  return l;
}

export function arcMark(from: Point, to: Point, bow: number, trimStart: number, trimEnd: number, width: number, alpha: number, head: boolean, glowAlpha: number, kind: number): Arc | null {
  const arc = arcMarks.take();
  if (!arcPathInto(arc.path, from, to, bow, trimStart, trimEnd)) return null;
  if (arc.width !== width) arc.width = width;
  if (arc.alpha !== alpha) arc.alpha = alpha;
  arc.head = head;
  if (arc.glow !== glowAlpha) arc.glow = glowAlpha;
  if (arc.kind !== kind) arc.kind = kind;
  arc.key = "";
  if (arc.reach !== 1) arc.reach = 1;
  if (arc.fadeStart !== 0) arc.fadeStart = 0;
  if (arc.fadeEnd !== 0) arc.fadeEnd = 0;
  return arc;
}

const expandedItems = new Set<string>();

/** The share of its full radius a capability disc is drawn at, 1 for a disc no crowd shrank. */
function crowdKept(d: Disc): number {
  const full = graphDiscRadiusPx("capability", F.model.capabilityById.get(d.id)?.elementIds.length ?? 0, F.P, F.growth);
  return Math.min(1, d.r / full);
}

/** A glow under one disc of the hovered or selected set, no wider for a crowd-shrunk disc than its size carries; the rest picture draws none. */
export function addGlow(d: Disc, ofProject: boolean): void {
  const { P, growth } = F;
  // Of several projects the one in focus is lit with its own; one alone has no lit set, only its share.
  if (ofProject && F.model.projects.length === 1) scratch[0] = F.projectShare;
  else loadGlowShare(d.id);
  // A domain's glow goes out while a concept of its own is selected, so the light gathers on the selection.
  const share = scratch[0]! * (!ofProject && F.model.domainById.has(d.id) ? 1 - ownerStepBack(d.id) : 1);
  if (share <= DRAWN_INK) return;
  const halo = ofProject ? P.projectGlowPx * growth : F.model.domainById.has(d.id) ? P.domainGlowPx * growth : d.r + P.capGlowPx * growth * crowdKept(d);
  const focusGain = d.focus ? FOCUS_GLOW_ALPHA / P.glowAlpha : 1;
  const alpha = Math.min(1, P.glowAlpha * focusGain) * d.ink * d.ink * share;
  const g = glows.take();
  if (g.x !== d.x) g.x = d.x;
  if (g.y !== d.y) g.y = d.y;
  if (g.r !== halo) g.r = halo;
  g.ink = d.hue;
  if (g.alpha !== alpha) g.alpha = alpha;
  L.glows.add(g);
}

function segmentBetween(a: Point, b: Point, ink: string, toElement: boolean): Segment {
  const s = segments.take();
  if (s.x0 !== a.x) s.x0 = a.x;
  if (s.y0 !== a.y) s.y0 = a.y;
  if (s.x1 !== b.x) s.x1 = b.x;
  if (s.y1 !== b.y) s.y1 = b.y;
  s.ink = ink;
  s.toElement = toElement;
  s.spoke = false;
  s.joins = 0;
  return s;
}

export function discAt(id: string, at: Point, hue: string, focus: boolean, state: Disc["state"]): Disc {
  const d = discs.take();
  d.id = id;
  if (d.x !== at.x) d.x = at.x;
  if (d.y !== at.y) d.y = at.y;
  d.hue = hue;
  d.focus = focus;
  d.state = state;
  if (d.hollow !== 0) d.hollow = 0;
  return d;
}

/**
 * A capability's hue: its domain's, tinted toward the selection's ink as far as it is lit, so every
 * concept the selection lights takes one colour whichever domain holds it. O(1).
 */
function litHue(id: string, domainId: string, domainHue: string): string {
  loadGlowShare(id);
  const lit = scratch[0]!;
  const tint = F.motion.tintShare(domainId);
  return lit <= tint ? domainHue : sunk(F.tokens.inks.project, F.tokens.inks.name, lit);
}

/** The state a disc other than a domain's capability draws: to review, else plain, since only a capability is compared with code. O(1). */
export function titleState(id: string): Disc["state"] {
  return F.evidence?.stateOf(id) === "stale" ? "stale" : "current";
}

/**
 * The line from one of several projects to a domain: `held` for one it holds, else one it lists and
 * another project holds. It sinks with whichever end sinks. O(1).
 */
export function planMembership(projectId: string, domainId: string, held: boolean, share: number): void {
  // While the folder is read its projects can stand before their domains do.
  if (F.contextMode || share <= DRAWN_INK || !F.layout.positions.has(domainId)) return;
  const projectAt = screenOf(projectId);
  const at = screenOf(domainId);
  if ( !segmentOnScreen(projectAt, at)) return;
  const s = segmentBetween(projectAt, at, F.tokens.inks.name, false);
  s.joins = held ? 1 : 2;
  s.alpha = (held ? F.P.linkDomainAlpha : F.P.linkListedAlpha) * share * Math.min(inkOf(projectId), inkOf(domainId)) * restingLineShare(domainId);
  L.segments.add(s);
  F.lineKinds |= FLAT_LINE_BITS.projects;
}

/** One domain's disc, its capability discs and links, and any element fan that draws. O(members). */
export function planCluster(c: FlatGraphCluster, projectAt: Point | null, projectInk: number): void {
  const { P, attention, contextMode } = F;
  const alphas = cacheFor(alphaCache, F.layout);
  const hue = hueOf(c.domainId);
  const at = screenOf(c.domainId);
  const domainHidden = lensHidden(c.domainId);
  alphas.set(c.domainId, domainHidden ? 0 : 1);
  loadMarkInk(c.domainId);
  const ink = scratch[0]!;
  if (projectAt && !contextMode && F.projectShare > DRAWN_INK && segmentOnScreen(projectAt, at)) {
    const s = segmentBetween(projectAt, at, F.tokens.inks.project, false);
    const alpha = P.linkDomainAlpha * F.projectShare * Math.min(ink, projectInk) * restingLineShare(c.domainId);
    if (s.alpha !== alpha) s.alpha = alpha;
    L.segments.add(s);
  }
  if (!domainHidden && onScreen(at)) {
    const d = discAt(c.domainId, at, hue, c.domainId === attention.focusId, titleState(c.domainId));
    const r = discRadius(c.domainId);
    if (d.r !== r) d.r = r;
    const discInk = ink * ownerInkShare(c.domainId);
    // While a concept of its own is selected the domain gives up its fill, keeping its size, so its weight steps back.
    const hollow = ownerStepBack(c.domainId);
    if (d.hollow !== hollow) d.hollow = hollow;
    if (d.ink !== discInk) d.ink = discInk;
    L.domains.add(d);
  }
  const evidence = F.evidence;
  // A hollow domain's member links start at its rim, so they never meet in the empty disc.
  const rimShare = ownerStepBack(c.domainId);
  const rimPx = rimShare > 0 ? discRadius(c.domainId) * rimShare : 0;
  for (let i = 0; i < c.items.length; i += 1) {
    const it = c.items[i]!;
    if (it.direct) {
      if (F.dotAlpha > DRAWN_INK || expandedItems.has(it.id)) planElements(it, at, hue);
      continue;
    }
    const itemAt = screenOf(it.id);
    loadMarkInk(it.id);
    const itemInk = scratch[0]!;
    const itemHidden = lensHidden(it.id);
    alphas.set(it.id, itemHidden ? 0 : 1);
    if (!contextMode && segmentOnScreen(at, itemAt)) {
      const s = segmentBetween(at, itemAt, hue, false);
      const apart = Math.hypot(itemAt.x - at.x, itemAt.y - at.y);
      if (rimPx > 0 && apart > rimPx) {
        s.x0 = at.x + ((itemAt.x - at.x) / apart) * rimPx;
        s.y0 = at.y + ((itemAt.y - at.y) / apart) * rimPx;
      }
      const alpha = P.linkCapAlpha * Math.min(ink, itemInk) * restingLineShare(it.id);
      if (s.alpha !== alpha) s.alpha = alpha;
      L.segments.add(s);
    }
    if (!itemHidden && onScreen(itemAt)) {
      const d = discAt(it.id, itemAt, litHue(it.id, c.domainId, hue), it.id === attention.focusId, evidence !== null ? evidence.stateOf(it.id) : "current");
      const r = discRadius(it.id);
      if (d.r !== r) d.r = r;
      if (d.ink !== itemInk) d.ink = itemInk;
      L.discs.add(d);
    }
    if (F.dotAlpha > DRAWN_INK || expandedItems.has(it.id)) planElements(it, itemAt, hue);
  }
}

/** The items whose element fans draw although dots are hidden: lit, lifted, required or the agent's. O(lit + lifted). */
let outs: ReadonlyMap<string, number> = new Map();

export function markExpandedItems(lit: ReadonlySet<string> | null, required: ReadonlySet<string>, agentOuts: ReadonlyMap<string, number>, lifted: ReadonlyMap<string, unknown> | null = null): void {
  expandedItems.clear();
  outs = agentOuts;
  const model = F.model;
  const add = (id: string) => {
    const owner = model.capabilityOf.get(id);
    if (owner !== undefined) expandedItems.add(owner);
    else if (!model.capabilityById.has(id) && !model.domainById.has(id)) {
      const domain = model.domainOf.get(id);
      if (domain) expandedItems.add(directItemId(domain));
    }
  };
  if (lit) for (const id of lit) add(id);
  if (lifted) for (const id of lifted.keys()) add(id);
  for (const id of required) add(id);
  for (const id of agentOuts.keys()) add(id);
}

function planElements(it: FlatGraphItem, itemAt: Point, hue: string): void {
  const { P, attention, contextMode } = F;
  const alphas = cacheFor(alphaCache, F.layout);
  loadMarkInk(it.direct ? it.domainId : it.id);
  const itemInk = scratch[0]!;
  const itemR = it.direct ? 0 : discRadius(it.id);
  for (let i = 0; i < it.elementIds.length; i += 1) {
    const elementId = it.elementIds[i]!;
    const lit = attention.lit?.has(elementId) === true;
    const shows = lit || (!contextMode && attention.lifted.has(elementId));
    const uncovered = lensHidden(elementId) ? 0 : Math.max(F.dotAlpha, shows ? F.focusness : 0, fanShare(elementId), F.required.has(elementId) ? 1 : 0, outs.get(elementId) ?? 0);
    if (uncovered <= DRAWN_INK) continue;
    const elementAt = screenOf(elementId);
    const visible = onScreen(elementAt);
    // A dot off screen keeps no radius, so it neither steps nor keeps the loop awake.
    const r = visible ? dotRadius(elementId) : 0;
    // Only a disc larger than the dot covers it, and never the selection's own, which its ring marks.
    const coverR = !visible || elementId === F.selectedId || elementId === F.leavingId ? 0 : itemR;
    let clear = coverR > r ? Math.hypot(elementAt.x - itemAt.x, elementAt.y - itemAt.y) - coverR - r : ROOM_WHOLE_PX;
    // A selection's line may end at a dot its capability's disc covers: the dot comes out over the disc, or the line would point at nothing.
    if (attention.selected && attention.named.has(elementId)) clear = Math.max(clear, ROOM_WHOLE_PX * F.focusness);
    if (visible && elementId !== F.selectedId && elementId !== F.leavingId && movedRoom(elementId) !== undefined) clear = Math.min(clear, crowdClear(elementId, r, elementAt));
    const shown = uncovered * smoothstep(ROOM_GONE_PX, ROOM_WHOLE_PX, clear);
    if (shown <= DRAWN_INK) continue;
    alphas.set(elementId, 1);
    shownElements.add(elementId);
    loadMarkInk(elementId);
    const elementInk = scratch[0]!;
    if (!contextMode && segmentOnScreen(itemAt, elementAt)) {
      const fanned = fanShare(elementId);
      // An element the domain holds itself is its member, so its line is a member capability's, not a satellite's.
      const s = segmentBetween(itemAt, elementAt, hue, !it.direct);
      s.spoke = fanned > 0;
      if (s.spoke) {
        // A spoke starts outside the selection ring, so the ring stays one unbroken circle.
        const length = Math.hypot(elementAt.x - itemAt.x, elementAt.y - itemAt.y) || 1;
        const start = Math.min(1, ((itemR + P.selectedRingGapPx + P.selectedRingPx) * fanned) / length);
        s.x0 = itemAt.x + (elementAt.x - itemAt.x) * start;
        s.y0 = itemAt.y + (elementAt.y - itemAt.y) * start;
        // And it stops at the dot's rim, so the dot reads whole.
        const end = Math.max(start, 1 - (r * fanned) / length);
        s.x1 = itemAt.x + (elementAt.x - itemAt.x) * end;
        s.y1 = itemAt.y + (elementAt.y - itemAt.y) * end;
      }
      const restAlpha = it.direct ? P.linkCapAlpha : P.linkElementAlpha;
      const alpha = (restAlpha + (P.fanSpokeAlpha - restAlpha) * fanned) * Math.min(itemInk, elementInk) * shown * restingLineShare(elementId);
      if (s.alpha !== alpha) s.alpha = alpha;
      L.segments.add(s);
    }
    if (visible) {
      const d = dots.take();
      const alpha = DOT_ALPHA * shown;
      d.id = elementId;
      if (d.x !== elementAt.x) d.x = elementAt.x;
      if (d.y !== elementAt.y) d.y = elementAt.y;
      if (d.r !== r) d.r = r;
      d.hue = hue;
      if (d.ink !== elementInk) d.ink = elementInk;
      if (d.alpha !== alpha) d.alpha = alpha;
      d.lit = lit;
      L.dots.add(d);
    }
  }
}

const LINE_TRIMS = new Float64Array(2);

/**
 * The focus's relations as kinded lines, each drawn `reach` of the way from its source end; a
 * taper's point stops short of the disc it reaches. A selection's fully drawn lines also become the
 * light layer's chords.
 */
/** The least angle, radians, between two lit lines where they leave the selection's rim. */
const SPREAD_MIN_RAD = 0.13;
/** The most a line's leaving angle is turned from its own straight way, radians. */
const SPREAD_MAX_RAD = 0.3;
const SPREAD_PASSES = 12;
type Leaving = { key: string; way: number; at: number };
const leavingPool: Leaving[] = [];
const leaving: Leaving[] = [];
/** Each lit line's leaving angle at the selection this frame, by line key. */
const leavingAt = new Map<string, number>();

/**
 * Turns the angles at which the selection's lit lines leave its rim apart to at least
 * `SPREAD_MIN_RAD`, each no more than `SPREAD_MAX_RAD` from its own way, so lines bound the same way
 * stay countable where they meet the selection. O(lines × SPREAD_PASSES + lines log lines).
 */
function spreadLeaving(motion: GraphMotion, focusId: string): void {
  leavingAt.clear();
  const at = screenAt(focusId);
  if (!at) return;
  leaving.length = 0;
  for (let i = 0; i < motion.drawnCount; i += 1) {
    const { line, reach } = motion.drawn[i]!;
    if (reach <= DRAWN_INK || (line.from !== focusId && line.to !== focusId) || alongSpoke(line.from, line.to)) continue;
    const other = screenAt(line.from === focusId ? line.to : line.from);
    if (!other) continue;
    const item = leavingPool[leaving.length] ?? (leavingPool[leaving.length] = { key: "", way: 0, at: 0 });
    item.key = line.key;
    item.way = Math.atan2(other.y - at.y, other.x - at.x);
    item.at = item.way;
    leaving.push(item);
  }
  const n = leaving.length;
  if (n < 2) return;
  leaving.sort((a, b) => a.way - b.way);
  for (let pass = 0; pass < SPREAD_PASSES; pass += 1) {
    let moved = false;
    for (let i = 0; i < n; i += 1) {
      const a = leaving[i]!;
      const b = leaving[(i + 1) % n]!;
      const gap = i + 1 < n ? b.at - a.at : b.at + Math.PI * 2 - a.at;
      if (gap >= SPREAD_MIN_RAD) continue;
      const push = (SPREAD_MIN_RAD - gap) / 2;
      a.at = Math.max(a.way - SPREAD_MAX_RAD, a.at - push);
      b.at = Math.min(b.way + SPREAD_MAX_RAD, b.at + push);
      moved = true;
    }
    if (!moved) break;
  }
  for (const item of leaving) if (Math.abs(item.at - item.way) > 1e-4) leavingAt.set(item.key, item.at);
}

/** Moves the selection's end of `arc` round its rim to `angle`, its curve leaving along that angle. O(1). */
function leaveAt(arc: Arc, focus: Point, angle: number, fromFocus: boolean): void {
  const { a, c, b } = arc.path;
  const end = fromFocus ? a : b;
  const r = Math.hypot(end.x - focus.x, end.y - focus.y);
  const reach = Math.hypot(c.x - end.x, c.y - end.y);
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const keptX = c.x - end.x;
  const keptY = c.y - end.y;
  end.x = focus.x + ux * r;
  end.y = focus.y + uy * r;
  // The control point goes only part of the way to the new heading, so the line turns near the rim
  // and keeps its own bow beyond it.
  c.x = end.x + LEAVE_TURN * ux * reach + (1 - LEAVE_TURN) * keptX;
  c.y = end.y + LEAVE_TURN * uy * reach + (1 - LEAVE_TURN) * keptY;
}

/** The share of the turn the control point takes toward a line's new leaving angle. */
const LEAVE_TURN = 0.5;

/** The ink a chosen concept's other lines keep while the far end of one of them is pointed at. */
const OTHER_LINES_INK = 0.3;

/** The far end of one of the chosen concept's lines, while it is pointed at; null at rest. O(lines). */
function pointedFarEnd(motion: GraphMotion): string | null {
  const { hoveredNodeId } = F.input;
  const { focusId, selected } = F.attention;
  if (!selected || !hoveredNodeId || hoveredNodeId === focusId) return null;
  for (let lineIndex = 0; lineIndex < motion.drawnCount; lineIndex += 1) {
    const { line, current } = motion.drawn[lineIndex]!;
    if (current && (line.from === hoveredNodeId || line.to === hoveredNodeId)) return hoveredNodeId;
  }
  return null;
}

export function focusLinks(motion: GraphMotion): void {
  const P = F.P;
  if (F.attention.focusId !== null) spreadLeaving(motion, F.attention.focusId);
  // A selection the map opened with (a deep link, a rebuilt world) changed nothing here, so it does not light.
  const chorded = motion.current.selected && motion.settled && Number.isFinite(motion.changedAt) && !F.input.reducedMotion;
  const devicePxPerCss = F.W > 0 ? F.input.ctx.canvas.width / F.W : 1;
  const farEnd = pointedFarEnd(motion);
  for (let lineIndex = 0; lineIndex < motion.drawnCount; lineIndex += 1) {
    const { line, reach, current } = motion.drawn[lineIndex]!;
    if (reach <= DRAWN_INK) continue;
    const a = screenAt(line.from);
    const b = screenAt(line.to);
    if (!a || !b) continue;
    const kind = LINE_KINDS.indexOf(line.kind) + 1;
    const tapered = line.kind === "needs" || line.kind === "neededBy";
    const betweenDomains = F.model.domainById.has(line.from) && F.model.domainById.has(line.to);
    const lift = line.lift;
    litLineTrimsInto(LINE_TRIMS, line.kind, discRadius(line.from), discRadius(line.to), P);
    // A line to a fanned element is a fan's length long: a taper that short reads as a blot, so it draws
    // at the taper's base width along that spoke, wider than the fan's member spokes, so a fanned
    // element the selection needs or is needed by reads apart from one it only holds.
    const withinFan = fanShare(line.from) > 0 || fanShare(line.to) > 0;
    // An impact hop narrows from the taper toward the hairline and fades as its dependant lies farther.
    const width = lift !== undefined ? P.lineHairPx + (P.lineTaperPx - P.lineHairPx) * lift
      : tapered ? (withinFan ? P.lineTaperPx : Math.min(P.lineTaperMaxPx, P.lineTaperPx + P.lineTaperGainPx * (line.weight - 1))) : line.kind === "relates" ? P.lineDotPx : P.lineHairPx;
    // A relation between a capability and its own fanned element runs straight along that element's spoke, from outside the ring.
    const spoke = alongSpoke(line.from, line.to);
    const ring = spoke ? P.selectedRingGapPx + P.selectedRingPx : 0;
    const ownsFrom = spoke && F.model.capabilityById.has(line.from) && fanShare(line.to) > 0;
    const mark = arcMark(a, b, spoke ? 0 : betweenDomains ? F.bows.of(line.key, a, b) : P.lineBow, LINE_TRIMS[0]! + (ownsFrom ? ring : 0), LINE_TRIMS[1]! + (spoke && !ownsFrom ? ring : 0), width, P.lineAlpha * (lift ?? 1) * (farEnd === null || line.from === farEnd || line.to === farEnd ? 1 : OTHER_LINES_INK), false, 0, kind);
    if (!mark) continue;
    const { a: start, b: end } = mark.path;
    if (reach * Math.hypot(end.x - start.x, end.y - start.y) * devicePxPerCss < 1) continue;
    mark.key = line.key;
    if (mark.reach !== reach) mark.reach = reach;
    const turned = leavingAt.get(line.key);
    if (turned !== undefined) leaveAt(mark, line.from === F.attention.focusId ? a : b, turned, line.from === F.attention.focusId);
    // A line that runs under a panel or off the canvas ends at the edge it leaves by, at a tag that names where it goes.
    const focusId = F.attention.focusId;
    const fromFocus = line.from === focusId;
    if (focusId !== null && (fromFocus || line.to === focusId)) {
      const farId = fromFocus ? line.to : line.from;
      endAtFar(mark, farId, fromFocus, focusId, line.kind === "neededBy" ? F.tokens.inks.reach : F.tokens.inks.arc, current ? reach : 0);
    }
    L.focusArcs.add(mark);
    if (current) F.lineKinds |= lift !== undefined ? FLAT_LINE_BITS.indirect : FLAT_LINE_BITS[line.kind] | (betweenDomains ? FLAT_LINE_BITS.domains : 0);
    // The light runs along the selection's own lines; its impact beyond them stays still.
    if (chorded && current && lift === undefined) frameChords.add(chordOf(mark, line.kind === "relates"));
  }
}

/**
 * A resting domain line: the taper a pointed domain draws toward a domain it needs, wide at the
 * domain that depends and pointed at the one it depends on, wider for more relations, in the
 * neutral resting ink at `share` of its strength. Null where the discs leave no room for it. O(1).
 */
export function restLine(arc: RestArc, share: number): Arc | null {
  const P = F.P;
  const a = screenAt(arc.from);
  const b = screenAt(arc.to);
  if (!a || !b) return null;
  litLineTrimsInto(LINE_TRIMS, "needs", discRadius(arc.from), discRadius(arc.to), P);
  const width = Math.min(P.lineTaperMaxPx, P.lineTaperPx + P.lineTaperGainPx * (arc.count - 1));
  const mark = arcMark(a, b, F.bows.of(arc.lineKey, a, b), LINE_TRIMS[0]!, LINE_TRIMS[1]!, width, P.restLineAlpha * share, false, 0, REST_ARC);
  if (!mark) return null;
  mark.key = arc.lineKey;
  return mark;
}

/** A chord runs the way impact travels: from what is needed, or the broader concept, toward what rests on it. */
function chordOf(arc: Arc, symmetric: boolean): DialChordLight {
  const chord = chordPool.take();
  const { a, c, b } = arc.path;
  const start = symmetric ? a : b;
  const end = symmetric ? b : a;
  chord.key = arc.key;
  // The line's own points: an edge tag may still move its end this frame, and its light goes with it.
  chord.a = start;
  chord.c = c;
  chord.b = end;
  if (chord.widthPx !== arc.width) chord.widthPx = arc.width;
  return chord;
}
