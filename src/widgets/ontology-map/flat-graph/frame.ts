import type { DialMarksResult } from "../dial/frame/marks";
import { recordDialFrame } from "../dial/frame/frame";
import type { DialFrameInput, DialFrameResult, DialModel } from "../dial/dial-shapes";
import { cachedAttentionWithImpact, attentionWithoutLines, cachedGraphAttention, type GraphAttention } from "./attention";
import { restArcs, drawnGrowth } from "./marks";
import { FLAT_MOTION, graphMotionOf, waveDelays } from "./motion";
import type { FlatGraphLayout, FlatGraphTokens } from "./flat-graph-shapes";
import { agentPlan } from "./agent/agent-plan";
import { arrivalLight } from "./arrival/arrival-plan";
import { clipOutNames, paintPlan } from "./frame/paint";
import { discRadius, dotRadius, forgetSettledStars, lensHidden, radiusAt, radiusNow, screenOf } from "./frame/place";
import { drawnFlowKeys, buildPlan } from "./frame/plan";
import { pool, fillProbeMarks } from "./frame/probe";
import { alphaCache, cacheFor, frameChords, framePlan, type Arc, type Disc, type FramePlan, type Name, F } from "./frame/state";

export { lastDrawnStale, lastOpenedDomainStar } from "./frame/place";
export { eachDrawnExitTag } from "./frame/exit-tags";

/** A focus line as the last Flat frame drew it: its `kind:from>to` key, its screen path, and how far of it is drawn. */
export type DrawnFocusLine = Pick<Arc, "key" | "path" | "reach">;

/** The focus lines the last Flat frame drew. */
export function lastFocusLines(): readonly DrawnFocusLine[] {
  return framePlan.focusArcs;
}

/** The names the last Flat frame drew, a name running out of ink included (`fading`). */
export function lastDrawnNames(): readonly Name[] {
  return framePlan.names;
}

/** Clips what follows out of the words of every name the last Flat frame drew, as its own lines are. */
export function cutOutDrawnNames(ctx: CanvasRenderingContext2D, namePadPx: number): void {
  clipOutNames(ctx, framePlan.names, namePadPx);
}

/** The concept discs the last Flat frame drew, its domains and project aside. */
export function lastDrawnDiscs(): readonly Disc[] {
  return framePlan.discs;
}

/** The domain discs the last Flat frame drew. */
export function lastDomainDiscs(): readonly Disc[] {
  return framePlan.domains;
}

/** The element dots the last Flat frame drew. */
export function lastDrawnDots(): readonly { id: string; x: number; y: number; r: number; alpha: number }[] {
  return framePlan.dots;
}

/** The rings the last Flat frame drew around a mark: the selection's and the agents'. */
export function lastDrawnRings(): readonly { x: number; y: number; r: number }[] {
  const rings = [];
  if (framePlan.selection) rings.push(framePlan.selection);
  rings.push(...agentPlan.circles);
  return rings;
}

/** The project's hub disc as the last Flat frame drew it, if it drew one. */
export function lastProjectDiscs(): readonly Disc[] {
  return framePlan.project;
}

/** Whether the last Flat frame drew one project, whose domains' titles stand below their discs or above them. */
export function lastDrewOneProject(): boolean {
  return F.model.projects.length <= 1;
}

/** A concept's mark on screen: its centre, its drawn radius, and the one it rests at with nothing pointed at or opened. */
export interface MarkStand { id: string; x: number; y: number; r: number; restR: number }

/**
 * Where the last Flat frame stands a concept, inside the view or beyond it: on its own mark, or on the
 * concept that holds it while this zoom folds it away. Null for one this map does not place. O(1).
 */
export function lastStandOf(id: string): MarkStand | null {
  const { model, layout } = F;
  if (!(layout.positions.has(id) || layout.itemAt.has(id)) || lensHidden(id)) return null;
  const isElement = !model.capabilityById.has(id) && !model.domainById.has(id) && !model.projects.some((project) => project.id === id) && !layout.orphanIds.includes(id);
  if (!isElement) {
    const { x, y } = screenOf(id);
    return { id, x, y, r: model.projects.some((project) => project.id === id) ? radiusAt(id, F.growth) : discRadius(id), restR: radiusNow(id) };
  }
  const isDrawn = (cacheFor(alphaCache, layout).get(id) ?? 0) > 0;
  const holder = model.capabilityOf.get(id) ?? model.domainOf.get(id) ?? null;
  if (!isDrawn) return holder === null ? null : lastStandOf(holder);
  const { x, y } = screenOf(id);
  return { id, x, y, r: dotRadius(id), restR: radiusNow(id) };
}

const linkProbeCache = new WeakMap<DialModel, DialMarksResult["flows"]["links"]>();

function linkProbes(model: DialModel): DialMarksResult["flows"]["links"] {
  let links = linkProbeCache.get(model);
  if (!links) linkProbeCache.set(model, (links = model.flows.map((f) => ({ key: f.key, u: f.a, v: f.b, uv: f.ab, vu: f.ba, total: f.total, relatesOnly: f.relatesOnly, attended: false }))));
  return links;
}

let deferred: { plan: FramePlan; tokens: FlatGraphTokens; ground: string; warning: string; growth: number } | null = null;

const UNSETTLED_MIX = 0.999;
/** No walked relations: an impact without them lifts its dependants and draws no hop line. */
const NONE_WALKED: ReadonlySet<string> = new Set();
const waveCache = new WeakMap<GraphAttention, { layout: FlatGraphLayout; delays: ReadonlyMap<string, number> }>();

/** One attention's wave delays over this layout's positions, kept while the layout stands. */
function wavesOf(attention: GraphAttention, layout: FlatGraphLayout): ReadonlyMap<string, number> {
  const hit = waveCache.get(attention);
  if (hit && hit.layout === layout) return hit.delays;
  const delays = waveDelays(attention, (id) => layout.positions.get(id) ?? layout.itemAt.get(id), FLAT_MOTION.waveMs);
  waveCache.set(attention, { layout, delays });
  return delays;
}

/** Paints the deferred lens-context frame once the classic edges are down. */
export function paintDeferredFlatGraph(ctx: CanvasRenderingContext2D): void {
  if (!deferred) return;
  paintPlan(ctx, deferred.plan, deferred.tokens, deferred.ground, deferred.warning, deferred.growth);
  deferred = null;
}

/** Flat as an attention-lit graph: same input and result contract as the dial frame it replaces. */
export function paintFlatGraphFrame(input: DialFrameInput, tokens: FlatGraphTokens): DialFrameResult {
  const { model } = input.dial;
  const contextMode = input.contextAlphas !== undefined;
  const focusId = contextMode ? null : input.focusedNodeId ?? input.hoveredNodeId;
  const selected = !contextMode && input.focusedNodeId !== null;
  const own = cachedGraphAttention(model, focusId, selected);
  // Beside a lens's lines a pointed concept's relations would read as more of them; a selection asks for its own.
  const base = input.lensNameSides !== undefined && !selected ? attentionWithoutLines(own) : own;
  // Only the person's selection carries its impact: a hover and the agent's focus never do.
  const impact = input.selectionImpact ?? null;
  const attention = selected && impact !== null && impact.focusId === input.focusedNodeId ? cachedAttentionWithImpact(model, base, impact, tokens.paint, input.impactWalked ?? NONE_WALKED) : base;
  const motion = graphMotionOf(input.worldKey, attention);
  const layout = input.dial.scene.graph!;
  motion.advance(attention, input.now, input.reducedMotion, (a) => wavesOf(a, layout));
  const mix = motion.settled ? 1 : Math.min(motion.progress, UNSETTLED_MIX);
  input.agent?.step({ now: input.now, reducedMotion: input.reducedMotion, free: input.freeRect, chrome: input.nameObstacles ?? [], screenOf: input.nodeScreen, homeOf: (id) => input.nodeAt?.(id) ?? layout.positions.get(id) });
  input.arrival?.step({ now: input.now, reducedMotion: input.reducedMotion, agentChanged: (id) => input.agent?.changed(id) === true });
  if (attention.selected) input.arrival?.dropLight();
  const built = buildPlan(input, tokens, motion);
  forgetSettledStars(input.focusedNodeId);
  const ground = input.mapTokens.canvasBgNear;
  const warning = tokens.inks.warning;
  const growth = drawnGrowth(model, layout, tokens.paint, input.zoomRatio, input.scale);
  if (input.deferPaint) deferred = { plan: built.plan, tokens, ground, warning, growth };
  else paintPlan(input.ctx, built.plan, tokens, ground, warning, growth);
  fillProbeMarks(built.plan, tokens, ground);
  // The resting lines' budget against every directed pair: the key says how many it leaves out.
  const directed = restArcs(model, Number.POSITIVE_INFINITY).length;
  const kept = restArcs(model, tokens.paint.restBudget).length;
  const drawn = drawnFlowKeys.items;
  const result: DialFrameResult = {
    branchScene: undefined,
    branchMembersAnimating: motion.active || F.lagging,
    contextOnly: contextMode,
    drawnCount: built.plan.discs.length + built.plan.domains.length + built.plan.dots.length + built.plan.project.length,
    tier: built.tier, alphas: built.alphas, picks: built.picks, rows: built.rows, labelBoxes: built.labelBoxes,
    light: arrivalLight(input.arrival ?? null) ?? { attentionKey: attention.key, focused: attention.selected, inkMix: mix, chords: frameChords.items },
    inkMix: mix, marks: pool, impact: attention.impact,
  };
  recordDialFrame(input, result, {
    links: linkProbes(model),
    drawn,
    budget: { shown: kept, total: directed, perEndCap: 0 },
    stubs: [],
  }, F.lineKinds);
  return result;
}
