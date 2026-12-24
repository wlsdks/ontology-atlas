import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import { isProject } from "../../dial/dial-model";
import type { Point } from "../../dial/dial-shapes";
import { sunk } from "../marks";
import { discRadius, dotRadius, inkOf, lensHidden, onScreen, ownerInkShare, screenOf } from "../frame/place";
import { DOT_ALPHA, DRAWN_INK, framePlan, F as frameState, type Disc, type Dot, type Name } from "../frame/state";
import { RING_DOT_PX, RING_GAP_PX, WAVE_PLACES, WIDENING_BY_PX, WIDENING_FROM_PX, type AgentMotion, type MarkInk } from "./agent-motion";

// A module-local name: see `F` in ../frame/state.
const F = frameState;

/** A changed place's rim, and what a selection or a lens may sink it to at most. */
export const CHANGED_RIM_PX = 2;
export const CHANGED_INK_MIN = 0.5;
/** On the selected concept the agent's ring stands outside the person's own. */
const RING_GAP_ON_SELECTED_PX = 8.5;
const BURST_RING_PX = 1.25;
const WIDENING_PX = 1.5;

/** How the agents' work colours one disc: its core's and its rim's colour, how much ink each holds, its rim's width, the share of its size it has landed at. */
export interface DiscTint { core: string; coreInk: number; rim: string; rimInk: number; rimPx: number; size: number }
export interface AgentCircle { x: number; y: number; r: number; px: number; alpha: number; ink: string }
/** A ring on its way between two concepts: a dot at its head, a line back to its tail. */
export interface AgentTrip { x: number; y: number; tailX: number; tailY: number; alpha: number; ink: string }

export interface AgentPlan {
  discs: Map<Disc, DiscTint>;
  dots: Map<Dot, { ink: string; share: number; size: number }>;
  circles: AgentCircle[];
  trips: AgentTrip[];
}

export const agentPlan: AgentPlan = { discs: new Map(), dots: new Map(), circles: [], trips: [] };

export function clearAgentPlan(): void {
  agentPlan.discs.clear();
  agentPlan.dots.clear();
  agentPlan.circles.length = 0;
  agentPlan.trips.length = 0;
}

/** What the last Flat frame drew of the agents, by concept: for the browser probe. */
export function lastAgentMarks(): { discs: Record<string, DiscTint>; dots: Record<string, string>; circles: AgentCircle[]; trips: AgentTrip[] } {
  return {
    discs: Object.fromEntries([...agentPlan.discs].map(([disc, tint]) => [disc.id, tint])),
    dots: Object.fromEntries([...agentPlan.dots].map(([dot, { ink }]) => [dot.id, ink])),
    circles: [...agentPlan.circles],
    trips: [...agentPlan.trips],
  };
}

const inks = new Map<string, MarkInk>();
const outs = new Map<string, number>();

const NO_OUTS: ReadonlyMap<string, number> = new Map();

/** Reads this frame's marks before anything is placed: an element under a ring comes out of its closed group. */
export function readAgentOuts(motion: AgentMotion | null | undefined, now: number): ReadonlyMap<string, number> {
  outs.clear();
  if (!motion) return NO_OUTS;
  motion.eachOut(now, (concept, share) => { if (share > DRAWN_INK && isOnMap(concept)) outs.set(concept, share); });
  return outs;
}

export function isOnMap(concept: string): boolean {
  return (F.layout.positions.has(concept) || F.layout.itemAt.has(concept)) && !lensHidden(concept);
}

const strongest = (into: MarkInk, from: MarkInk, share: number, inside: boolean): void => {
  // A closed group takes its element's white whole, but a change inside it only as a rim: the concept itself did not change.
  if (from.read * share > into.read) {
    into.read = from.read * share;
    into.earlier = from.earlier;
  }
  into.rim = Math.max(into.rim, from.rim * share);
  if (!inside) into.core = Math.max(into.core, from.core * share);
};

function lend(concept: string, ink: MarkInk, share: number, inside: boolean): void {
  let own = inks.get(concept);
  if (!own) inks.set(concept, (own = { read: 0, earlier: 0, core: 0, rim: 0 }));
  strongest(own, ink, share, inside);
}

/** Colours the marks the frame has placed and lays the agents' rings over them. O(marks drawn + marked concepts). */
export function planAgentMarks(motion: AgentMotion, now: number, tokens: OntologyMapTokens, waitingInk: string): void {
  inks.clear();
  const drawnDots = new Map<string, Dot>();
  for (const dot of framePlan.dots) drawnDots.set(dot.id, dot);
  motion.eachInk(now, (concept, ink) => {
    const { model } = F;
    if (isDrawnAsDisc(concept)) return lend(concept, ink, 1, false);
    // What of the element the zoom hides, its capability shows for it; an element the domain holds itself, the domain.
    const shown = Math.min(1, (drawnDots.get(concept)?.alpha ?? 0) / DOT_ALPHA);
    if (shown > 0) lend(concept, ink, 1, false);
    const owner = model.capabilityOf.get(concept) ?? model.domainOf.get(concept);
    if (owner && shown < 1) lend(owner, ink, 1 - shown, true);
  });

  if (inks.size > 0) {
    tintDiscs(framePlan.discs, F.P.capRimPx, tokens);
    tintDiscs(framePlan.domains, F.P.domainRimPx, tokens);
    tintDiscs(framePlan.project, F.P.domainRimPx, tokens);
    for (const [concept, dot] of drawnDots) {
      const ink = inks.get(concept);
      if (!ink) continue;
      const changed = Math.max(ink.core, ink.rim);
      dot.ink = markedInk(concept, dot.ink, Math.max(ink.read, changed), ink.rim);
      agentPlan.dots.set(dot, { ink: sunk(tokens.recentChange, sunk(readInk(ink, tokens), dot.hue, ink.read), changed), share: Math.max(ink.read, changed), size: 1 });
    }
  }

  // Newest-known places first, so past the cap it is the oldest that go without.
  for (const { concept, alpha } of motion.burstFrames(now).slice(0, WAVE_PLACES)) circle(concept, RING_GAP_PX, BURST_RING_PX, alpha, tokens.amberHub);
  for (const { concept, share, alpha } of motion.wideningFrames(now)) circle(concept, WIDENING_FROM_PX + WIDENING_BY_PX * share, WIDENING_PX, alpha, tokens.recentChange);
  planRings(motion, now, tokens, waitingInk);
}

/**
 * A marked place is drawn at its name's ink: the map rests its marks below that, and white at rest
 * would be one more grey. It sinks with the rest under a selection, a change only so far.
 */
function markedInk(concept: string, drawn: number, marked: number, changed: number): number {
  const lifted = inkOf(concept) * ownerInkShare(concept);
  return Math.max(drawn + (Math.max(drawn, lifted) - drawn) * marked, CHANGED_INK_MIN * changed);
}

const readInk = (ink: MarkInk, tokens: OntologyMapTokens): string => sunk(tokens.agentReadEarlier, tokens.agentRead, ink.earlier);

function tintDiscs(marks: readonly Disc[], rimPx: number, tokens: OntologyMapTokens): void {
  for (const disc of marks) {
    const ink = inks.get(disc.id);
    if (!ink || Math.max(ink.read, ink.rim) <= DRAWN_INK) continue;
    const read = sunk(readInk(ink, tokens), disc.hue, ink.read);
    const coreShare = Math.max(ink.read, ink.core);
    const coreAlpha = disc.focus ? 1 : F.P.coreAlpha;
    agentPlan.discs.set(disc, {
      core: sunk(tokens.recentChange, read, ink.core),
      rim: sunk(tokens.recentChange, read, ink.rim),
      rimPx: rimPx + (Math.max(rimPx, CHANGED_RIM_PX) - rimPx) * ink.rim,
      coreInk: markedInk(disc.id, disc.ink, coreShare, ink.core) * (coreAlpha + (1 - coreAlpha) * coreShare),
      rimInk: markedInk(disc.id, disc.ink, Math.max(ink.read, ink.rim), ink.rim),
      size: 1,
    });
  }
}

/** The name of a concept the agent changed itself turns teal with it. */
export function tintAgentNames(names: readonly Name[], tokens: OntologyMapTokens): void {
  if (inks.size === 0) return;
  for (const name of names) {
    const ink = inks.get(name.name.id);
    if (ink && ink.core > DRAWN_INK) name.color = sunk(tokens.recentChangeName, name.color, ink.core);
  }
}

/** Whether a concept draws as a disc of its own, rather than as an element's dot. O(1). */
export function isDrawnAsDisc(concept: string): boolean {
  const { model } = F;
  return isProject(model, concept) || model.domainById.has(concept) || model.capabilityById.has(concept) || F.orphans.has(concept);
}

/** The drawn radius of a concept's mark this frame, whichever kind it is. */
export function markRadius(concept: string): number {
  return isDrawnAsDisc(concept) ? discRadius(concept) : dotRadius(concept);
}

/** The place that stands for `concept` this frame: itself, or the group its hidden element is in. */
export function standIn(concept: string): string | null {
  if (!isOnMap(concept)) return null;
  const { model } = F;
  const hidden = !isDrawnAsDisc(concept) && !framePlan.dots.some((dot) => dot.id === concept);
  const place = hidden ? model.capabilityOf.get(concept) ?? model.domainOf.get(concept) ?? null : concept;
  return place !== null && isOnMap(place) ? place : null;
}

function circle(concept: string, gapPx: number, px: number, alpha: number, ink: string): void {
  const place = standIn(concept);
  if (place === null || alpha <= DRAWN_INK) return;
  const at = screenOf(place);
  if (!onScreen(at)) return;
  const r = markRadius(place) + gapPx;
  if (agentPlan.circles.some((other) => other.x === at.x && other.y === at.y && other.r === r)) return;
  agentPlan.circles.push({ x: at.x, y: at.y, r, px, alpha, ink });
}

/** A lens that takes the whole map over draws no marks; the rings stand nowhere until it closes. */
export function hideAgentRings(motion: AgentMotion, now: number): void {
  inks.clear();
  motion.spots.clear();
  for (const ring of motion.ringFrames(now)) motion.spots.set(ring.agentId, { x: 0, y: 0, r: 0, drawn: false });
}

const toScreen = (world: Point): Point => ({ x: world.x * F.scale + F.originX, y: world.y * F.scale + F.originY });

function planRings(motion: AgentMotion, now: number, tokens: OntologyMapTokens, waitingInk: string): void {
  motion.spots.clear();
  const taken = new Set<string>();
  for (const ring of motion.ringFrames(now)) {
    // An element a ring stands on is brought out for it, so the ring keeps to the element's own place.
    if (!isOnMap(ring.concept)) {
      if (!motion.spots.has(ring.agentId)) motion.spots.set(ring.agentId, { x: 0, y: 0, r: 0, drawn: false });
      continue;
    }
    const at = screenOf(ring.concept);
    const ink = sunk(waitingInk, tokens.amberHub, ring.waiting);
    const selectedGap = ring.concept === F.input.focusedNodeId ? RING_GAP_ON_SELECTED_PX - RING_GAP_PX : 0;
    const full = markRadius(ring.concept) + ring.gapPx + selectedGap;
    motion.spots.set(ring.agentId, { x: at.x, y: at.y, r: full, drawn: true });
    if (ring.trip) {
      const { start } = ring.trip;
      const from = "concept" in start ? (isOnMap(start.concept) ? screenOf(start.concept) : at) : toScreen(start);
      const head = { x: from.x + (at.x - from.x) * ring.trip.head, y: from.y + (at.y - from.y) * ring.trip.head };
      agentPlan.trips.push({ ...head, tailX: from.x + (at.x - from.x) * ring.trip.tail, tailY: from.y + (at.y - from.y) * ring.trip.tail, alpha: ring.alpha, ink });
      continue;
    }
    // Two agents on one concept share one ring.
    if (ring.alpha <= DRAWN_INK || taken.has(ring.concept) || !onScreen(at)) continue;
    taken.add(ring.concept);
    agentPlan.circles.push({ x: at.x, y: at.y, r: RING_DOT_PX + (full - RING_DOT_PX) * ring.share, px: ring.px, alpha: ring.alpha, ink });
  }
}
