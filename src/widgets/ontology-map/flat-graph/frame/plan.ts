import { dialEvidenceView, isProject } from "../../dial/dial-model";
import { createMeasureText } from "../../dial/fit";
import type { MeasureText } from "../../dial/dial-shapes";
import { dialChordPresence } from "../../dial/frame/frame";
import { dialPlacementLine, dialPlacementOf } from "../../dial/placement";
import type { Box, DialFrameInput, DialFrameResult, DialModel, DialPick, DialRowPick, Point } from "../../dial/dial-shapes";
import { labelFontFamily } from "../../render/labels";
import { FONT_WEIGHT } from "@/shared/ui/tokens/font-weight";
import { FLAT_LINE_BITS, type GraphAttention } from "../attention";
import type { HubBlock } from "../line-bow";
import { graphDiscRadiusPx, restArcs, smoothstep, drawnGrowth, orphansOf } from "../marks";
import { MOTION_SHARE, type GraphMotion } from "../motion";
import { admittedNames, boxUnderAny, forgetStandingNames, nameBlockEnd, selectedDiscRadius } from "../names";
import { type PlacedName } from "../names/placed-name";
import { hubBlocksOf } from "../names/titles";
import { stepScale, zoomFloorOf, zoomStep } from "../names/zoom-step";
import { openedElements } from "../open";
import { openRadiusPx } from "../open-star";
import type { FlatGraphLayout, FlatGraphPaintTokens, FlatGraphTokens } from "../flat-graph-shapes";
import { clearAgentPlan, hideAgentRings, planAgentMarks, readAgentOuts, tintAgentNames } from "../agent/agent-plan";
import { clearArrivalPlan, planArrivals, restingFlowShare, tintArrivedNames } from "../arrival/arrival-plan";
import { planFanPushes } from "./fan-push";
import { LineBows } from "./line-bows";
import { alternateHeld, handOverNames, planName, placeName, NAME_RANKS, nameRanks, plannedNames, plannedShows, nameRank, blockShows, memberBlockShows, noteLitNames, planNameFallbacks, standsOnFallback, keepsOffTags, endsLensLine, isTitleUnderLine, standAcrossDisc } from "./name-plan";
import { grownMarks, collectGrownMarks, collectLeavingNames, sideClearOfNames, stepsFromName } from "./name-room";
import { arrangeExitTags, exitedShare, obstaclesWithTags, restartExitTags } from "./exit-tags";
import { hueOf, loadGlowShare, loadMarkInk, inkOf, screenOf, screenAt, onScreen, pickable, radiusNow, discRadius, grownIds, openedRadius, dotRadius, planOpenStars, lensHidden, ownerStepBack, radiusOf, radiusAt, unsteppedScreen, easedPx } from "./place";
import { disc, light, addGlow, discAt, planCluster, planMembership, markExpandedItems, focusLinks, restLine, titleState } from "./plan-marks";
import { DRAWN_INK, ELEMENT_PICK_PX, type Disc, type Name, type Ring, type LabelBox, FrameList, names, hubNames, dotRows, nameRows, labelBoxPool, pickPool, POOLS, setBox, type StampedPoint, alphaCache, frameChords, shownElements, cacheFor, L, framePlan, PLAN_LISTS, type DrawnMarks, F as frameState, scratch } from "./state";

// A module-local name: see `F` in ./state.
const F = frameState;

const LIGHT_SINK_GAIN = 1.4;
/** How much of its reach a cluster's light gives up as it gathers on a selected concept of its own. */
const SELECTION_LIGHT_SHRINK = 0.45;

/** One width memo per model, so a closed folder's names leave with its model. */
const measureByModel = new WeakMap<DialModel, MeasureText>();
function measureTextOf(model: DialModel): MeasureText {
  let measure = measureByModel.get(model);
  if (!measure) measureByModel.set(model, (measure = createMeasureText()));
  return measure;
}

/** Drops a model's measured widths: its names changed, or a face arrived that they were not measured in. */
const withLensTagBoxes: Box[] = [];

/** `boxes` and the lens's rank tags in one reused list; `boxes` itself with no tag. O(boxes + tags). */
function withLensTags(boxes: readonly Box[], lensTags: readonly Box[] | undefined): readonly Box[] {
  if (!lensTags || lensTags.length === 0) return boxes;
  withLensTagBoxes.length = 0;
  for (const box of boxes) withLensTagBoxes.push(box);
  for (const box of lensTags) withLensTagBoxes.push(box);
  return withLensTagBoxes;
}

/** The projects' blocks, kept per model and written in place, so a still frame allocates nothing. */
const hubsByModel = new WeakMap<DialModel, { family: string; layout: FlatGraphLayout; floor: number; blocks: HubBlock[]; radii: number[]; bows: LineBows }>();

function hubBlocksNow(model: DialModel, labels: DialFrameInput["labels"], measureText: MeasureText, fontFamily: string, floor: number): { blocks: readonly HubBlock[]; bows: LineBows } {
  let held = hubsByModel.get(model);
  if (!held || held.family !== fontFamily || held.layout !== F.layout || held.floor !== floor) {
    const blocks = hubBlocksOf({ model, layout: F.layout, tokens: F.P, labels, measureText, fontFamily, discRadius, zoomFloorScale: floor });
    for (const block of blocks) block.at = { x: 0, y: 0 };
    hubsByModel.set(model, (held = { family: fontFamily, layout: F.layout, floor, blocks, radii: blocks.map((block) => discRadius(block.id)), bows: new LineBows() }));
  }
  for (let i = 0; i < held.blocks.length; i += 1) {
    const block = held.blocks[i]!;
    const at = screenOf(block.id);
    const grown = discRadius(block.id) - held.radii[i]!;
    // The name moves out with its disc; the side without one is the disc itself.
    held.radii[i] = held.radii[i]! + grown;
    block.upPx += grown;
    block.downPx += grown;
    block.gainedPx = (block.gainedPx ?? 0) + grown;
    block.at.x = at.x;
    block.at.y = at.y;
  }
  return held;
}

export function forgetMeasuredNames(model: DialModel): void {
  measureByModel.delete(model);
  hubsByModel.delete(model);
}

const selectionRing: Ring = { x: 0, y: 0, r: 0, alpha: 0, ink: "" };

function ring(into: Ring, x: number, y: number, r: number, alpha: number, ink: string): Ring {
  if (into.x !== x) into.x = x;
  if (into.y !== y) into.y = y;
  if (into.r !== r) into.r = r;
  if (into.alpha !== alpha) into.alpha = alpha;
  into.ink = ink;
  return into;
}

/** A drawn dot answers before a name drawn over it: rows are hit last-first, so dots go last. */
function dotRow(p: DialPick): DialRowPick {
  const row = dotRows.take();
  row.id = p.id;
  const box = row.box;
  const minX = p.x - p.r;
  const maxX = p.x + p.r;
  const minY = p.y - p.r;
  const maxY = p.y + p.r;
  if (box.minX !== minX) box.minX = minX;
  if (box.maxX !== maxX) box.maxX = maxX;
  if (box.minY !== minY) box.minY = minY;
  if (box.maxY !== maxY) box.maxY = maxY;
  return row;
}

function elementPick(id: string, at: Point): DialPick {
  const p = pickPool.take();
  p.id = id;
  const r = Math.max(ELEMENT_PICK_PX, dotRadius(id));
  p.solid = false;
  if (p.x !== at.x) p.x = at.x;
  if (p.y !== at.y) p.y = at.y;
  if (p.r !== r) p.r = r;
  p.reachPx = Math.max(r, F.P.pickMinPx);
  return p;
}

function nameMark(name: PlacedName, x: number, y: number, ink: number, color: string, halo: number): Name {
  const n = names.take();
  n.name = name;
  if (n.x !== x) n.x = x;
  if (n.y !== y) n.y = y;
  if (n.ink !== ink) n.ink = ink;
  if (n.room !== 1) n.room = 1;
  n.fading = false;
  n.backed = name.backed === true;
  n.color = color;
  if (n.halo !== halo) n.halo = halo;
  return n;
}

const screenCache = new WeakMap<FlatGraphLayout, Map<string, StampedPoint>>();

const radiusCaches = new WeakMap<FlatGraphLayout, { growth: number; scale: number; radii: Map<string, number> }>();
const flowKeyCache = new WeakMap<DialModel, Map<string, Map<string, string>>>();

const framePicks = new FrameList<DialPick>();
const frameRows = new FrameList<DialRowPick>();
const frameLabelBoxes = new FrameList<LabelBox>();
export const drawnFlowKeys = new FrameList<string>();

const NO_IDS: ReadonlySet<string> = new Set();
const NO_LINES: GraphAttention["lines"] = [];
const NO_BOXES: readonly Box[] = [];
/** The names this frame whose admitted side runs under chrome, reused so a frame allocates nothing. */
const underChrome = new Set<string>();

/** Disc radii at one growth and scale, kept until the zoom changes either. */
function radiusCacheFor(layout: FlatGraphLayout, growth: number, scale: number): Map<string, number> {
  const hit = radiusCaches.get(layout);
  if (hit && hit.growth === growth && hit.scale === scale) return hit.radii;
  const radii = new Map<string, number>();
  radiusCaches.set(layout, { growth, scale, radii });
  return radii;
}

/** The flow a domain pair belongs to, either way round; built once per model. */
function flowKeyOf(model: DialModel, a: string, b: string): string | undefined {
  let byFrom = flowKeyCache.get(model);
  if (!byFrom) {
    byFrom = new Map();
    for (const f of model.flows) {
      for (const [u, v] of [[f.a, f.b], [f.b, f.a]] as const) {
        let to = byFrom.get(u);
        if (!to) byFrom.set(u, (to = new Map()));
        to.set(v, f.key);
      }
    }
    flowKeyCache.set(model, byFrom);
  }
  return byFrom.get(a)?.get(b);
}

const drawnRadii = new WeakMap<object, DrawnMarks>();

/** The world that replaces `before` draws on from its last frame: a name that loses its room fades, one that finds room comes in. O(1). */
export function carryDrawnMarks(before: object, after: object): void {
  const drawn = drawnRadii.get(before);
  if (drawn) drawnRadii.set(after, drawn);
}

function pickOf(d: Disc): DialPick {
  const p = pickPool.take();
  p.id = d.id;
  p.solid = true;
  if (p.x !== d.x) p.x = d.x;
  if (p.y !== d.y) p.y = d.y;
  if (p.r !== d.r) p.r = d.r;
  p.reachPx = Math.max(d.r, F.P.pickMinPx);
  return p;
}

export function buildPlan(input: DialFrameInput, tokens: FlatGraphTokens, motion: GraphMotion) {
  const attention = motion.current;
  const mix = motion.baseMix;
  const { model, scene } = input.dial;
  const measureText = measureTextOf(model);
  const layout = scene.graph!;
  const P = tokens.paint;
  const inks = tokens.inks;
  const contextMode = input.contextAlphas !== undefined;
  const growth = drawnGrowth(model, layout, P, input.zoomRatio, input.scale);
  const origin = input.toScreen(0, 0);
  F.input = input; F.model = model; F.layout = layout; F.tokens = tokens; F.P = P;
  F.motion = motion; F.attention = attention;
  F.contextMode = contextMode; F.scale = input.scale; F.originX = origin.x; F.originY = origin.y;
  F.W = input.viewportWidth; F.H = input.viewportHeight; F.growth = growth; F.stamp += 1;
  F.screen = cacheFor(screenCache, layout); F.radii = radiusCacheFor(layout, growth, input.scale); F.orphans = orphansOf(layout);
  let drawn = drawnRadii.get(input.worldKey);
  if (!drawn) drawnRadii.set(input.worldKey, (drawn = { frame: 0, marks: new Map(), names: new Map(), namesBefore: [], namesNow: [], tags: new Map(), tagFocus: { x: 0, y: 0, now: 0, frame: -1 } }));
  drawn.frame += 1;
  const before = drawn.namesBefore;
  drawn.namesBefore = drawn.namesNow;
  drawn.namesNow = before;
  drawn.namesNow.length = 0;
  F.names = drawn;
  F.drawn = drawn.marks; F.frame = drawn.frame; F.now = input.now; F.reducedMotion = input.reducedMotion; F.lagging = false;
  grownIds.clear();
  const step = zoomStep(input.scale, P.zoomStepsPerOctave);
  const stepGrowth = drawnGrowth(model, layout, P, (input.zoomRatio * stepScale(step, P.zoomStepsPerOctave)) / input.scale, stepScale(step, P.zoomStepsPerOctave));
  stepGrowthNow[0] = stepGrowth;
  stepGrowthNow[1] = stepScale(step, P.zoomStepsPerOctave);
  restFloor = input.scale / input.zoomRatio;
  const focusness = motion.share(MOTION_SHARE.focus, attention.lit ? 1 : 0);
  const evidence = input.evidence ? dialEvidenceView(model, input.evidence) : null;
  const measured = evidence?.measured === true;
  F.elementPitch = scene.medianElementPitch;
  const elementSpacingPx = scene.medianElementPitch * input.scale;
  const dotAlpha = smoothstep(P.dotSpacingFromPx, P.dotSpacingFullPx, elementSpacingPx);
  F.dotAlpha = dotAlpha;
  F.focusness = focusness;
  F.evidence = measured ? evidence : null;
  const selected = contextMode ? null : input.focusedNodeId;
  F.selectedId = selected !== null && !isProject(model, selected) && !model.domainById.has(selected) ? selected : null;
  F.opened.length = 0;
  F.starCount = 0;
  const left = motion.previous.focusId;
  F.leavingId = !motion.settled && motion.previous.selected && left !== null && left !== F.selectedId && !isProject(model, left) && !model.domainById.has(left) ? left : null;
  // The selection never stands in its own star, so its radius asks for the selected radius alone; its fan rings what it draws.
  if (F.selectedId !== null) {
    const owner = model.capabilityOf.get(F.selectedId);
    const r = selectedRadiusClearOfOwner(F.selectedId, selectedDiscRadius(radiusNow(F.selectedId), P, growth), owner, P);
    if (F.selectedR !== r) F.selectedR = r;
    const share = attention.selected && attention.focusId === F.selectedId ? mix : 1;
    const elements = openedElements(model, layout, F.selectedId, P, discRadius(F.selectedId), input.scale, growth);
    if (elements !== null && share > 0) F.opened.push({ elements, share });
  }
  planOpenStars(input.focusedNodeId);
  if (F.leavingId !== null) {
    const r = openedRadius(F.leavingId, radiusNow(F.leavingId));
    if (F.leavingR !== r) F.leavingR = r;
    const elements = openedElements(model, layout, F.leavingId, P, discRadius(F.leavingId), input.scale, growth);
    if (elements !== null && mix < 1) F.opened.push({ elements, share: 1 - mix });
  }
  planRingSteps(model, P);
  planFanPushes(input.focusedNodeId !== null && model.domainById.has(input.focusedNodeId) ? input.focusedNodeId : null);
  const projectShare = motion.share(MOTION_SHARE.project, attention.focusId !== null && attention.focusId === model.projectId ? 1 : 0);
  if (F.projectShare !== projectShare) F.projectShare = projectShare;
  F.lineKinds = 0;

  for (let pIndex = 0; pIndex < POOLS.length; pIndex += 1) {
    const p = POOLS[pIndex]!;
    p.reset();
  }
  const plan = framePlan;
  for (let listIndex = 0; listIndex < PLAN_LISTS.length; listIndex += 1) PLAN_LISTS[listIndex]!.restart();
  restartExitTags();
  plan.selection = null;
  clearAgentPlan();
  clearArrivalPlan();
  F.arrival = contextMode ? null : input.arrival?.showing() ?? null;
  const agent = contextMode ? null : input.agent;
  const alphas = cacheFor(alphaCache, layout);
  if (alphas.size === 0) for (const id of model.domainOf.keys()) alphas.set(id, 0);
  for (let elementIndex = 0; elementIndex < shownElements.size; elementIndex += 1) alphas.set(shownElements.items[elementIndex]!, 0);
  shownElements.restart();
  const picks = framePicks;
  picks.restart();
  const required = input.requiredBranchIds ?? NO_IDS;
  F.required = required;
  markExpandedItems(contextMode ? null : attention.lit, required, readAgentOuts(agent, input.now), contextMode ? null : attention.lifted);

  for (let cIndex = 0; cIndex < layout.clusters.length; cIndex += 1) {
    const c = layout.clusters[cIndex]!;
    const ink = inkOf(c.domainId);
    const home = layout.positions.get(c.domainId) ?? c.centre;
    const domainAt = screenOf(c.domainId);
    // While a concept of its own is selected, the cluster's light gathers on the selection, on the selection's clock.
    const back = F.selectedId !== null || F.leavingId !== null ? ownerStepBack(c.domainId) : 0;
    const own = F.selectedId !== null && model.domainOf.get(F.selectedId) === c.domainId ? F.selectedId : F.leavingId;
    const toward = back > 0 && own !== null ? screenOf(own) : null;
    const x = domainAt.x + (c.centre.x - home.x) * input.scale + (toward ? (toward.x - domainAt.x - (c.centre.x - home.x) * input.scale) * back : 0);
    const y = domainAt.y + (c.centre.y - home.y) * input.scale + (toward ? (toward.y - domainAt.y - (c.centre.y - home.y) * input.scale) * back : 0);
    const r = c.footprint * input.scale * P.lightReach * (1 - SELECTION_LIGHT_SHRINK * back);
    const alpha = P.lightAlpha * Math.min(1, ink * LIGHT_SINK_GAIN) * (contextMode ? P.sinkInk : 1) * (input.lensDim ?? 1);
    if (!lensHidden(c.domainId) && alpha > 0.002 && x + r > 0 && y + r > 0 && x - r < F.W && y - r < F.H) L.lights.add(light(x, y, r, hueOf(c.domainId), alpha));
  }

  for (let pIndex = 0; pIndex < model.projects.length; pIndex += 1) {
    const { id } = model.projects[pIndex]!;
    if (!layout.positions.has(id)) continue;
    alphas.set(id, 1);
    loadMarkInk(id);
    // The project rests in the neutral ink like every mark, so the selection's ink is never read at rest.
    L.project.add(disc(id, screenOf(id), radiusAt(id, growth), hueOf(id), scratch[0]!, id === attention.focusId, titleState(id)));
  }
  // One project's lines to its domains come with its own focus; of several, they rest unless one leads.
  const alone = model.projects.length === 1 && layout.positions.has(model.projects[0]!.id) ? model.projects[0]!.id : null;
  if (alone) loadMarkInk(alone);
  const projectInk = alone ? scratch[0]! : 0;
  const projectAt = alone ? screenOf(alone) : null;
  if (model.projects.length > 1) {
    for (let pIndex = 0; pIndex < model.projects.length; pIndex += 1) {
      const { id, domainIds, listedIds } = model.projects[pIndex]!;
      if (!layout.positions.has(id)) continue;
      loadGlowShare(id);
      const share = model.firstLeads ? scratch[0]! : 1;
      for (let i = 0; i < domainIds.length; i += 1) planMembership(id, domainIds[i]!, true, share);
      for (let i = 0; i < listedIds.length; i += 1) planMembership(id, listedIds[i]!, false, 1);
    }
  }
  for (let cIndex = 0; cIndex < layout.clusters.length; cIndex += 1) planCluster(layout.clusters[cIndex]!, projectAt, projectInk);
  for (let idIndex = 0; idIndex < layout.orphanIds.length; idIndex += 1) {
    const id = layout.orphanIds[idIndex]!;
    const at = screenOf(id);
    const hidden = lensHidden(id);
    alphas.set(id, hidden ? 0 : 1);
    if (hidden || !onScreen(at)) continue;
    const d = discAt(id, at, inks.name, id === attention.focusId, model.capabilityById.has(id) && F.evidence !== null ? F.evidence.stateOf(id) : titleState(id));
    const r = discRadius(id);
    loadMarkInk(id);
    const ink = scratch[0]!;
    if (d.r !== r) d.r = r;
    if (d.ink !== ink) d.ink = ink;
    L.discs.add(d);
  }
  L.lights.seal(); L.project.seal(); L.segments.seal(); L.domains.seal(); L.discs.seal(); L.dots.seal();
  shownElements.seal();

  const presence = dialChordPresence(input.dialTokens, input.domainAppear);
  const restAlpha = (1 - focusness) * presence * (input.lensDim ?? 1);
  drawnFlowKeys.restart();
  const fontFamily = labelFontFamily();
  // The Flat camera's zoom-out floor is its overview entry, where the zoom ratio is 1; a camera below
  // it (the floor rose past it) only climbs, so names need hold no lower than where it stands.
  const zoomFloorScale = input.zoomRatio > 0 ? zoomFloorOf(input.scale / Math.max(1, input.zoomRatio)) : 0;
  const projects = hubBlocksNow(model, input.labels, measureText, fontFamily, zoomFloorScale);
  F.hubs = projects.blocks;
  F.bows = projects.bows;
  F.bows.see(F.hubs, P.lineBow, zoomFloorScale > 0 ? Math.min(1, zoomFloorScale / input.scale) : 1);
  if (!contextMode && restAlpha > DRAWN_INK) {
    const rest = restArcs(model, P.restBudget);
    for (let arcIndex = 0; arcIndex < rest.length; arcIndex += 1) {
      const arc = rest[arcIndex]!;
      const mark = restLine(arc, restAlpha * restingFlowShare(arc) * Math.min(inkOf(arc.from), inkOf(arc.to)));
      if (!mark) continue;
      L.arcs.add(mark);
      F.lineKinds |= FLAT_LINE_BITS.rest;
      const key = flowKeyOf(model, arc.from, arc.to);
      if (key !== undefined && !drawnFlowKeys.has(key)) drawnFlowKeys.add(key);
    }
  }
  frameChords.restart();
  if (!contextMode) focusLinks(motion);
  L.arcs.seal(); L.focusArcs.seal(); drawnFlowKeys.seal(); frameChords.seal();

  const selectedId = input.focusedNodeId;
  if (selectedId && !contextMode) {
    const at = screenAt(selectedId);
    if (at) {
      const pulse = input.selectionPulse?.nodeId === selectedId ? input.selectionPulse.scaleFactor : 1;
      plan.selection = ring(selectionRing, at.x, at.y, (discRadius(selectedId) + P.selectedRingGapPx) * pulse, mix, inks.project);
    }
  } else if (F.leavingId !== null && !contextMode) {
    const at = screenAt(F.leavingId);
    if (at) plan.selection = ring(selectionRing, at.x, at.y, discRadius(F.leavingId) + P.selectedRingGapPx, 1 - mix, inks.project);
  }

  const admitUnder = (a: GraphAttention) => admittedNames({
    model, layout, tokens: P, labels: input.labels, measureText, fontFamily, scale: input.scale, growth: stepGrowth,
    elementLabel: input.elementLabel, staleByDomain: measured ? evidence!.staleByDomain : null,
    lit: contextMode ? null : a.lit, focusId: a.focusId, attentionKey: contextMode ? `context|${a.key}` : a.key, openStarId: F.starNow ? input.focusedNodeId : null,
    selected: a.selected, named: a.named, reach: a.reach, lines: contextMode ? NO_LINES : a.lines,
    discRadius: stepRadius, sizesAt: restSizesAt, elementSpacingPx, hubCaption: null, zoomFloorScale, tails: input.lensTails ?? null, heldSides: input.lensNameSides ?? null, asked: contextMode ? input.askedIds ?? null : null,
    fresh: agent?.changedItself ?? null,
  });
  collectGrownMarks();
  collectLeavingNames();
  const admission = admitUnder(attention);
  const leaving = F.leavingId;
  const chrome = input.nameObstacles ?? NO_BOXES;
  // An edge tag keeps clear of the names the selection lights, so it takes its place once they have theirs.
  if (!contextMode) {
    noteLitNames(admission.names, chrome, selectedId);
    arrangeExitTags();
  }
  // A far end named by its tag at the edge gives its disc way as the tag comes in, so it is named once
  // and stays on the map where no tag is drawn.
  for (const list of [plan.discs, plan.domains]) for (let i = 0; i < list.length; i += 1) {
    const d = list[i]!;
    const gone = exitedShare(d.id);
    if (gone > 0) d.ink *= 1 - gone;
  }
  for (let i = 0; i < plan.dots.length; i += 1) {
    const d = plan.dots[i]!;
    const gone = exitedShare(d.id);
    if (gone > 0) d.alpha *= 1 - gone;
  }

  for (let dIndex = 0; dIndex < plan.domains.length; dIndex += 1) {
    const d = plan.domains[dIndex]!;
    addGlow(d, false);
  }
  for (let dIndex = 0; dIndex < plan.discs.length; dIndex += 1) {
    const d = plan.discs[dIndex]!;
    addGlow(d, false);
  }
  for (let dIndex = 0; dIndex < plan.project.length; dIndex += 1) {
    const d = plan.project[dIndex]!;
    addGlow(d, true);
  }
  L.glows.seal();
  // After the glows, which keep the concepts' own hues.
  if (agent) planAgentMarks(agent, input.now, input.mapTokens, inks.warning);
  if (F.arrival) planArrivals(F.arrival, input.mapTokens);

  // A dimmed name gives way to an edge tag as to the toolbar; a name the selection lights keeps its place
  // while its concept stands on the free map.
  // Under a lens a name it does not count gives way to a rank tag too; a counted one keeps its place.
  const edgeTagged = obstaclesWithTags(chrome);
  const tagged = withLensTags(edgeTagged, input.lensTagBoxes);
  // A name gives way to the names drawn before it, so while names give way they are drawn in the
  // order they rank; with nothing grown no name gives way, and admission's order stands. O(names).
  const ranked = grownMarks.size > 0;
  const ranks = nameRanks;
  const planned = plannedNames;
  const shows = plannedShows;
  ranks.length = admission.names.length;
  planned.length = admission.names.length;
  shows.length = admission.names.length;
  const starId = F.starNow && input.focusedNodeId !== null && model.domainById.has(input.focusedNodeId) ? input.focusedNodeId : null;
  const memberOfStar = (id: string) => starId !== null && model.capabilityById.has(id) && model.domainOf.get(id) === starId;
  underChrome.clear();
  for (let nIndex = 0; nIndex < admission.names.length;) {
    const end = nameBlockEnd(admission.names, nIndex);
    const id = admission.names[nIndex]!.id;
    const givesWayToLines = input.lensNameSides !== undefined && id !== attention.focusId && !endsLensLine(id);
    const under = keepsOffTags(id) && !givesWayToLines ? chrome : input.lensTails?.has(id) === true ? edgeTagged : tagged;
    const show = givesWayToLines && isTitleUnderLine(admission.names[nIndex]!) ? false : memberOfStar(id) ? memberBlockShows(admission.names, nIndex, end, under)
      : blockShows(admission.names, nIndex, end, under, contextMode ? null : selectedId) && !(end === nIndex + 1 && standsOnFallback(admission.names[nIndex]!, admission.fallbacks.get(id), tagged));
    for (let i = nIndex; i < end; i += 1) {
      planned[i] = admission.names[i]!;
      shows[i] = show;
    }
    nIndex = end;
  }
  // A title a line of the lens runs through stands across its disc where it can.
  for (let nIndex = 0; input.lensNameSides !== undefined && nIndex < planned.length;) {
    const end = nameBlockEnd(planned, nIndex);
    const { id } = planned[nIndex]!;
    if (!shows[nIndex] && id !== attention.focusId && !endsLensLine(id) && isTitleUnderLine(planned[nIndex]!)) standAcrossDisc(nIndex, end, planned, shows, tagged);
    nIndex = end;
  }
  // An open star's member whose side runs under chrome, a tag or out of the free map takes the best of its other
  // sides that clears it and every other name drawn now or the frame before, members in admission's order.
  // O(members off their side × other sides × (names + names drawn before)).
  for (let nIndex = 0; nIndex < admission.names.length;) {
    const end = nameBlockEnd(admission.names, nIndex);
    const id = planned[nIndex]!.id;
    const alternates = shows[nIndex] || end !== nIndex + 1 ? undefined : admission.alternates.get(id);
    // The side it stands on comes first, so a name at the rim does not hop between two that both fit.
    const stands = alternates === undefined ? -1 : alternateHeld(id, alternates);
    for (let k = stands < 0 ? 0 : -1; alternates !== undefined && k < alternates.length && !shows[nIndex]; k += 1) {
      const side = k < 0 ? stands : k;
      if (memberBlockShows(alternates, side, side + 1, tagged) && sideClearOfNames(alternates[side]!, planned, shows)) {
        planned[nIndex] = alternates[side]!;
        shows[nIndex] = true;
      }
    }
    // A name in the way of a lens's line goes rather than moves, or it would stand elsewhere after every hover.
    const isOnlyUnderLine = input.lensNameSides !== undefined && blockShows(planned, nIndex, end, edgeTagged, null);
    if (!shows[nIndex] && !memberOfStar(id) && end === nIndex + 1 && !isOnlyUnderLine) underChrome.add(id);
    for (let i = nIndex; i < end; i += 1) {
      const n = planned[i]!;
      if (!ranked && shows[i]) planName(n, alphas, n.id === leaving ? mix : 1, false);
      ranks[i] = ranked && shows[i] ? nameRank(n) : -1;
    }
    nIndex = end;
  }
  if (ranked) {
    for (let rank = 0; rank < NAME_RANKS; rank += 1) {
      for (let i = 0; i < planned.length; i += 1) {
        const n = planned[i]!;
        if (ranks[i] === rank) planName(n, alphas, n.id === leaving ? mix : 1, false);
      }
    }
  }
  planNameFallbacks(admission.fallbacks, alphas, tagged, starId, underChrome);
  // A deselected name keeps its selected size and fades on the exit mix while its rest name fades in.
  if (leaving !== null) {
    const before = admitUnder(motion.previous);
    for (let nIndex = 0; nIndex < before.names.length;) {
      const end = nameBlockEnd(before.names, nIndex);
      if (before.names[nIndex]!.id === leaving && blockShows(before.names, nIndex, end, chrome, null)) {
        for (let i = nIndex; i < end; i += 1) planName(before.names[i]!, alphas, 1 - mix, true);
      }
      nIndex = end;
    }
  } else if (!contextMode && attention.lit === null && !F.starNow) forgetStandingNames(layout);
  // A name the frame before drew that is no longer admitted keeps its place while its ink runs out.
  const drewBefore = F.names.namesBefore;
  for (let i = 0; i < drewBefore.length; i += 1) {
    const row = drewBefore[i]!;
    if (row.frame !== F.frame && row.admitted !== F.frame) placeName(row, alphas, 1, true);
  }
  handOverNames();
  const hub = plan.project[0];
  const placement = hub ? dialPlacementOf(input.dial) : null;
  const hubText = placement ? dialPlacementLine(placement.state, placement.progress, input.labels) : null;
  if (hub && hubText) {
    const font = hubCaptionFont(P.captionPx, fontFamily);
    const w = measureText(hubText, font);
    const dy = (F.hubs.length > 1 ? F.hubs[0]!.downPx : hub.r) + P.nameGapPx + P.captionPx / 2;
    const name = hubNames.take();
    name.id = hub.id; name.text = hubText; name.font = font;
    if (name.dy !== dy) name.dy = dy;
    setBox(name.box, -w / 2 - P.namePadPx, w / 2 + P.namePadPx, dy - P.captionPx / 2 - P.namePadPx, dy + P.captionPx / 2 + P.namePadPx);
    if (!boxUnderAny(chrome, hub.x + name.box.minX, hub.x + name.box.maxX, hub.y + name.box.minY, hub.y + name.box.maxY)) {
      L.names.add(nameMark(name, hub.x, hub.y + dy, inkOf(hub.id), inks.name, P.nameHaloPx));
    }
  }

  L.names.seal();
  if (input.agent && !agent) hideAgentRings(input.agent, input.now);
  if (agent) tintAgentNames(plan.names, input.mapTokens);
  if (F.arrival) tintArrivedNames(F.arrival, plan.names, input.mapTokens);

  if (plan.dots.length > 0) for (let elementIndex = 0; elementIndex < shownElements.size; elementIndex += 1) {
    const elementId = shownElements.items[elementIndex]!;
    const at = screenAt(elementId);
    if (at && pickable(at)) picks.add(elementPick(elementId, at));
  }
  const elementPicks = picks.size;
  for (let dIndex = 0; dIndex < plan.discs.length; dIndex += 1) {
    const d = plan.discs[dIndex]!;
    picks.add(pickOf(d));
  }
  for (let dIndex = 0; dIndex < plan.domains.length; dIndex += 1) {
    const d = plan.domains[dIndex]!;
    picks.add(pickOf(d));
  }
  for (let dIndex = 0; dIndex < plan.project.length; dIndex += 1) {
    const d = plan.project[dIndex]!;
    picks.add(pickOf(d));
  }
  const rows = frameRows;
  rows.restart();
  const labelBoxes = frameLabelBoxes;
  labelBoxes.restart();
  const pad = P.namePadPx;
  for (let nIndex = 0; nIndex < plan.names.length; nIndex += 1) {
    const n = plan.names[nIndex]!;
    if (n.fading) continue;
    const ox = n.x - n.name.dx;
    const oy = n.y - n.name.dy;
    const label = labelBoxPool.take();
    label.nodeId = n.name.id;
    label.text = n.name.text;
    setBox(label, ox + n.name.box.minX + pad, ox + n.name.box.maxX - pad, oy + n.name.box.minY + pad, oy + n.name.box.maxY - pad);
    labelBoxes.add(label);
    if (n.ink > P.sinkInk && n.name.role !== "units" && n.name.role !== "orphans" && n.name.role !== "reach") {
      const row = nameRows.take();
      row.id = n.name.id;
      setBox(row.box, ox + n.name.box.minX, ox + n.name.box.maxX, oy + n.name.box.minY, oy + n.name.box.maxY);
      rows.add(row);
    }
  }
  for (let i = 0; i < elementPicks; i += 1) rows.add(dotRow(picks.items[i]!));

  return { plan, alphas, picks: picks.seal(), rows: rows.seal(), labelBoxes: labelBoxes.seal(), tier: (dotAlpha > 0.5 ? "element" : "circuit") as DialFrameResult["tier"] };
}

const hubFonts = new Map<string, string>();

function hubCaptionFont(px: number, family: string): string {
  let font = hubFonts.get(family);
  if (font === undefined) hubFonts.set(family, (font = `${FONT_WEIGHT.signature} ${px}px ${family}`));
  return font;
}

/**
 * The name admission's disc radius at this frame's zoom step. A module function, not a closure: a
 * closure kept across frames would hold the frame that made it, and through it an unmounted canvas.
 */
const stepGrowthNow = new Float64Array(2);

function stepRadius(id: string): number {
  const own = radiusOf(id, stepGrowthNow[0]!, stepGrowthNow[1]!);
  const star = F.stars[0]!;
  const room = F.starNow ? star.rooms.get(id) : undefined;
  if (room === undefined) return own;
  // Names stand where the star has fully opened, so they never move as it opens.
  const nearestOwn = room.nearestId === null ? 0 : radiusOf(room.nearestId, stepGrowthNow[0]!, stepGrowthNow[1]!);
  const fixedPx = star.domain ? graphDiscRadiusPx("domain", 0, F.P, stepGrowthNow[0]!) : star.fixedPx;
  return openRadiusPx(own, room, star.world ? stepGrowthNow[1]! : 1, fixedPx, F.P, nearestOwn);
}

/** The floor `restSizesAt` reads this frame's zoom ratios against, at module level for the reason above. */
let restFloor = 0;

function restSizesAt(scale: number): { growth: number; discRadius(id: string): number } {
  const growth = drawnGrowth(F.model, F.layout, F.P, scale / restFloor, scale);
  return { growth, discRadius: (id) => radiusOf(id, growth, scale) };
}

/** Air between a selected element's ring and its capability's disc, so the two read as two marks. */
const RING_AIR_PX = 6;

/** How far a ringed element at `at` with radius `r` must stand further from its capability for the ring to clear that disc. */
function ringShortfall(at: { x: number; y: number }, owner: { x: number; y: number }, ownerId: string, r: number, P: FlatGraphPaintTokens): number {
  return radiusNow(ownerId) + P.selectedRingGapPx + P.selectedRingPx + RING_AIR_PX + r - Math.hypot(at.x - owner.x, at.y - owner.y);
}

/**
 * A selected element grows only as far as its ring still clears the capability disc it hangs from,
 * and never below its own resting size.
 */
function selectedRadiusClearOfOwner(id: string, wanted: number, ownerId: string | undefined, P: FlatGraphPaintTokens): number {
  if (ownerId === undefined) return wanted;
  const room = wanted - ringShortfall(unsteppedScreen(id), unsteppedScreen(ownerId), ownerId, wanted, P);
  return Math.max(radiusNow(id), Math.min(wanted, room));
}

const stepKeys = new Map<string, string>();
const stepKey = (id: string) => {
  let key = stepKeys.get(id);
  if (key === undefined) stepKeys.set(id, (key = `${id}\u0000ring-step`));
  return key;
};

/** The way each stepped mark last stepped, kept so a step eases home along the line it went out on. */
const stepWays = new Map<string, { ux: number; uy: number }>();

/** The ringed element of `ownerId` that `id` shares a capability with, if any. */
function ringedSibling(id: string, ownerId: string, model: DialModel): string | null {
  for (const ringed of [F.selectedId, F.leavingId]) if (ringed !== null && ringed !== id && model.capabilityOf.get(ringed) === ownerId) return ringed;
  return null;
}

/**
 * Where a ringed element (the selection, or one just deselected) hangs too close for its ring to
 * clear its capability's disc even at its resting size, it steps off along the line from that
 * capability by the shortfall; its sibling dots that its grown ring would reach step off along the
 * line from it by theirs. Each step eases across frames from where it last drew, toward its
 * shortfall while the element is ringed and back to nothing after, so a selection moving between
 * two elements never snaps. O(ringed elements' siblings).
 */
function planRingSteps(model: DialModel, P: FlatGraphPaintTokens): void {
  F.steps.clear();
  planNameSteps(model);
  for (const ringed of [F.selectedId, F.leavingId]) {
    if (ringed === null) continue;
    F.stepped.add(ringed);
    const ownerId = model.capabilityOf.get(ringed);
    if (ownerId !== undefined) for (const sibling of model.capabilityById.get(ownerId)?.elementIds ?? []) F.stepped.add(sibling);
  }
  const ringReach = P.selectedRingGapPx + P.selectedRingPx + RING_AIR_PX;
  // Ringed elements first, so their siblings step from where the ring now stands.
  for (const pass of [true, false]) for (const id of F.stepped) {
    const ringed = id === F.selectedId || id === F.leavingId;
    if (ringed !== pass) continue;
    const ownerId = model.capabilityOf.get(id);
    if (ownerId === undefined) {
      F.stepped.delete(id);
      stepWays.delete(id);
      continue;
    }
    const at = unsteppedScreen(id);
    const sibling = ringed ? null : ringedSibling(id, ownerId, model);
    const from = ringed ? unsteppedScreen(ownerId) : sibling !== null ? screenOf(sibling) : null;
    let target = 0;
    if (from !== null) {
      const dx = at.x - from.x;
      const dy = at.y - from.y;
      const apart = Math.hypot(dx, dy);
      if (apart > 1e-6) {
        stepWays.set(id, { ux: dx / apart, uy: dy / apart });
        target = ringed
          ? Math.max(0, ringShortfall(at, from, ownerId, discRadius(id), P))
          : Math.max(0, discRadius(sibling!) + ringReach + radiusNow(id) - apart);
      }
    }
    const px = easedPx(stepKey(id), target);
    const way = stepWays.get(id);
    if (px <= STEP_REST_PX && !ringed) {
      F.stepped.delete(id);
      stepWays.delete(id);
      continue;
    }
    if (px > STEP_REST_PX && way !== undefined) F.steps.set(id, { px, ux: way.ux, uy: way.uy });
  }
}

/** Air, px, a disc keeps from the selection's name block. */
const NAME_AIR_PX = 8;
/**
 * Air, px, a disc keeps when it stands on a row of the name block beside the edge the name reads from:
 * there a disc a word away reads as the name's own mark.
 */
const NAME_LEAD_AIR_PX = 48;
/** How far past its own box a disc's resting place is looked at for the name block, px. */
const NAME_REACH_PX = 48;

const nameStepKeys = new Map<string, { across: string; down: string }>();
const nameStepKey = (id: string) => {
  let key = nameStepKeys.get(id);
  if (key === undefined) nameStepKeys.set(id, (key = { across: `${id}\u0000name-step-across`, down: `${id}\u0000name-step-down` }));
  return key;
};

/**
 * Where a capability's disc stands within `NAME_AIR_PX` of the selection's name block as the last
 * frame drew it, the disc steps aside by the shortfall, away from the block's nearest point, so the
 * name never reads as that disc's. One whose centre a zoom carries under the block leaves by the
 * nearest edge that takes it no nearer the selection's own mark, the way the zoom moves it too. Each
 * step eases on the marks' clock, across and down apart, so a disc that changes its way glides past
 * the name, and back after. The block is read from the frame before, so the name and the disc never
 * chase each other in one frame. O(capabilities) cheap tests, exact ones near the block.
 */
function planNameSteps(model: DialModel): void {
  const box = F.selectedNameBox;
  F.selectedNameBox = null;
  const selected = F.selectedId;
  if (box !== null && selected !== null) {
    for (const id of model.capabilityById.keys()) {
      if (id === selected || F.nameStepped.has(id) || !stepsFromName(id)) continue;
      const home = F.layout.positions.get(id);
      if (!home) continue;
      const x = home.x * F.scale + F.originX;
      const y = home.y * F.scale + F.originY;
      if (x < box.minX - NAME_REACH_PX || x > box.maxX + NAME_REACH_PX || y < box.minY - NAME_REACH_PX || y > box.maxY + NAME_REACH_PX) continue;
      F.nameStepped.add(id);
    }
  }
  const mark = selected === null || F.nameStepped.size === 0 ? null : unsteppedScreen(selected);
  for (const id of F.nameStepped) {
    const at = unsteppedScreen(id);
    let across = 0;
    let down = 0;
    // One chosen while it stood aside for the last choice's name goes home: beside its own name it would never rest.
    if (box !== null && selected !== null && id !== selected) {
      const nx = Math.min(Math.max(at.x, box.minX), box.maxX);
      const ny = Math.min(Math.max(at.y, box.minY), box.maxY);
      const apart = Math.hypot(at.x - nx, at.y - ny);
      if (apart > 1e-6) {
        // A name reads from its left edge, so a disc on one of its rows just before it reads as its mark.
        const onRow = at.y >= box.minY && at.y <= box.maxY;
        const leads = onRow && at.x < box.minX;
        const short = Math.max(0, radiusNow(id) + (leads ? NAME_LEAD_AIR_PX : NAME_AIR_PX) - apart);
        across = ((at.x - nx) / apart) * short;
        down = ((at.y - ny) / apart) * short;
      } else {
        const right = at.x >= mark!.x;
        const below = at.y >= mark!.y;
        const toSide = right ? box.maxX - at.x : at.x - box.minX;
        const toRow = below ? box.maxY - at.y : at.y - box.minY;
        const past = radiusNow(id) + NAME_AIR_PX;
        if (toSide < toRow) across = (toSide + past) * (right ? 1 : -1);
        else down = (toRow + past) * (below ? 1 : -1);
      }
    }
    const key = nameStepKey(id);
    const x = easedPx(key.across, across);
    const y = easedPx(key.down, down);
    const px = Math.hypot(x, y);
    if (px > STEP_REST_PX) F.steps.set(id, { px, ux: x / px, uy: y / px });
    else if (across === 0 && down === 0) F.nameStepped.delete(id);
  }
}

/** A step shorter than this draws as none. */
const STEP_REST_PX = 0.05;
