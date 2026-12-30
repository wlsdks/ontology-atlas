import { isPreviewEndpoint } from "../../render/preview-edge";
import { computeSelectionPulse } from "../../model/ambient/selection-pulse";
import { clearDialFrame, dialOwnsFlatPaint, paintDialFrame } from "../../dial/frame/frame";
import { readDialTokens } from "../../dial/tokens";
import { paintDialMarks } from "../../dial/frame/paint";
import type { DialFrameMarks } from "../../dial/frame/marks";
import type { DialFrameInput, DialFrameResult } from "../../dial/dial-shapes";
import { paintDeferredFlatGraph, paintFlatGraphFrame } from "../../flat-graph/frame";
import { readFlatGraphTokens } from "../../flat-graph/tokens";
import { impactWalkedRelations } from "../../flat-graph/attention";
import type { FlatGraphTokens } from "../../flat-graph/flat-graph-shapes";
import { tierAssemblyAppear } from "../../morph/tier-assembly";
import { RECENT_SPOTLIGHT_REVEAL_MAX, spotlightRevealsHidden } from "../../model/visibility/tier-visibility";
import { passState, effectiveAlphaByIdReused } from "./frame-state";
import { paintFocusLineCaptions } from "./labels/line-captions";
import type { FrameInputs } from "./frame-begin";
import type { Box } from "../../dial/dial-shapes";
import { lensDialInput, paintLensOverlay } from "./lens/lens-frame";
import { paintVisitTags } from "./lens/visit-tags";

/** The map left free of the panels and the top and bottom insets, where names may be drawn. */
function freeRectOf(frame: FrameInputs): Box {
  const insets = frame.panelInsets ?? { left: 0, right: 0 };
  return {
    minX: Math.max(0, insets.left),
    minY: frame.tokens.safeInsetTop,
    maxX: frame.viewportWidth - Math.max(0, insets.right),
    maxY: frame.viewportHeight - frame.tokens.safeInsetBottom,
  };
}

/** A path's concepts, which come in walking order, with where it starts and where it ends first. O(path). */
function pathEndsFirst(path: ReadonlySet<string> | null): readonly string[] | null {
  if (path === null || path.size === 0) return null;
  const walk = [...path];
  return walk.length < 3 ? walk : [walk[0]!, walk.at(-1)!, ...walk.slice(1, -1)];
}

/** The concepts the open lens names before every other. A set wider than the map can read names only its first. */
export function namedFirst(lensKind: string, spotlightIds: ReadonlySet<string> | null): readonly string[] | null {
  if (lensKind === "path") return pathEndsFirst(spotlightIds);
  if (lensKind === "constellation" && spotlightIds !== null) return [...spotlightIds].slice(0, RECENT_SPOTLIGHT_REVEAL_MAX);
  return null;
}

function paintOwnedDial(frame: FrameInputs, contextAlphas?: ReadonlyMap<string, number>, contextInkAlphas?: ReadonlyMap<string, number>): DialFrameResult | null {
  const { world, camera, viewportWidth, viewportHeight, tokens, now, reducedMotion, appearById, selectionPulse, ctx } = frame;
  const dial = frame.realmDial ?? world.dial;
  if (!dial)
    return null;
  let dialTokens;
  let graphTokens: FlatGraphTokens | null = null;
  try {
    dialTokens = readDialTokens();
    if (dial.scene.graph) graphTokens = readFlatGraphTokens();
  }
  catch {
    clearDialFrame();
    return null;
  }
  const camX = camera.x.value;
  const camY = camera.y.value;
  const scale = camera.scale.value;
  const halfW = viewportWidth / 2;
  const halfH = viewportHeight / 2;
  const toScreen = (x: number, y: number) => ({ x: (x - camX) * scale + halfW, y: (y - camY) * scale + halfH });
  const pulse = !reducedMotion && selectionPulse !== null
    ? computeSelectionPulse(now - selectionPulse.startAtMs, tokens.selectPulseDurationMs, tokens.selectPulseScaleDelta)
    : null;
  const revealedIds = frame.spotlightIds !== null && spotlightRevealsHidden(frame.mapLensKind, frame.spotlightIds.size) ? frame.spotlightIds : [];
  const requiredBranchIds = new Set([...revealedIds, ...(frame.trailLensKeepIds ?? [])]);
  for (const edge of [frame.selectedEdge, frame.previewEdge]) {
    if (edge) { requiredBranchIds.add(edge.sourceId); requiredBranchIds.add(edge.targetId); }
  }
  const input: DialFrameInput = {
    requiredBranchIds, contextInkAlphas,
    askedIds: namedFirst(frame.mapLensKind, frame.spotlightIds),
    contextAlphas, deferPaint: contextAlphas !== undefined,
    ctx, dial, worldKey: world,
    nodeScreen: (id) => {
      const node = world.nodeById.get(id);
      return node ? toScreen(node.x, node.y) : null;
    },
    nodeAt: (id) => world.nodeById.get(id),
    toScreen, scale, zoomRatio: frame.zoomRatio,
    viewportWidth, viewportHeight,
    freeRect: freeRectOf(frame),
    nameObstacles: frame.panelInsets?.nameObstacles,
    mapTokens: tokens, dialTokens, labels: frame.dial?.labels ?? null, evidence: frame.dial?.evidence ?? null,
    hoveredNodeId: frame.hoveredNodeId, focusedNodeId: frame.focusedNodeId, agentFocusNodeId: frame.agentFocusNodeId,
    selectionImpact: frame.dial?.selectionImpact ?? null,
    impactWalked: frame.dial?.selectionImpact ? impactWalkedRelations(world.edges) : undefined,
    selectionPulse: pulse && selectionPulse ? { nodeId: selectionPulse.nodeId, ...pulse } : null,
    appearOf: (id) => Math.min(1, Math.max(0, appearById?.get(id) ?? 1)) * (frame.realmOutsideReturnAlphaById?.get(id) ?? 1),
    elementLabel: (id) => world.nodeById.get(id)?.label ?? null,
    now, reducedMotion, agent: frame.dial?.agent, arrival: frame.dial?.arrival,
    domainAppear: tierAssemblyAppear(world, "domain", now) ?? 1,
    ...(graphTokens ? lensDialInput(frame) : null),
  };
  const result = graphTokens ? paintFlatGraphFrame(input, graphTokens) : paintDialFrame(input);
  if (passState.effectiveAlphaWorld?.deref() !== world) {
    effectiveAlphaByIdReused.clear();
    passState.effectiveAlphaWorld = new WeakRef(world);
  }
  for (let i = 0; i < world.nodes.length; i += 1) {
    const id = world.nodes[i]!.id;
    // The lens's dim is part of the alpha a concept is drawn at.
    effectiveAlphaByIdReused.set(id, (result.alphas.get(id) ?? 0) * (input.lensInk?.(id) ?? 1));
  }
  passState.drawnLabelBoxes = result.labelBoxes;
  passState.drawnRelationCaptions = [];
  passState.drawnNodeCount = result.drawnCount;
  return result;
}

export function prepareBranchContext(frame: FrameInputs, alphas: ReadonlyMap<string, number>): DialFrameResult | null {
  const scene = (frame.realmDial ?? frame.world.dial)?.scene;
  if (!(scene?.branches || scene?.graph) || frame.domeOn || (!frame.realmDial && (frame.realmDepthById !== null || frame.wardingRing !== null))) return null;
  const contextAlphas = new Map(alphas);
  const contextInkAlphas = new Map(alphas);
  if (frame.pathLensActive || frame.constellationLensActive) {
    for (const [id, alpha] of contextAlphas) {
      const kept = frame.spotlightIds?.has(id) === true || frame.hoveredNodeId === id || isPreviewEndpoint(frame.previewEdge, id);
      contextInkAlphas.set(id, alpha * frame.spotlightSink(kept));
    }
  }
  return paintOwnedDial(frame, contextAlphas, contextInkAlphas);
}

export function paintBranchContext(frame: FrameInputs, result: DialFrameResult) {
  const marks = result.marks as DialFrameMarks;
  if ((frame.realmDial ?? frame.world.dial)?.scene.graph) {
    paintDeferredFlatGraph(frame.ctx);
    const free = freeRectOf(frame);
    paintLensOverlay(frame, free, result.labelBoxes);
    paintVisitTags(frame, free, result.labelBoxes);
  } else paintDialMarks(frame.ctx, marks, frame.tokens, { now: frame.now, reducedMotion: frame.reducedMotion, numeralHaloPx: readDialTokens().numeralHaloPx });
  const insets = frame.panelInsets ?? { left: 0, right: 0 };
  return {
    reservations: (marks.blocks ?? []).map((block) => ({ bbox: block.box, priority: 100, ownerId: block.id })),
    safe: { left: insets.left, right: frame.viewportWidth - insets.right, top: frame.tokens.safeInsetTop, bottom: frame.viewportHeight - frame.tokens.safeInsetBottom },
  };
}

// True when the dial owned the whole frame, so the map passes must not run.
export function paintDial(frame: FrameInputs): boolean {
  const { world, realmDepthById, wardingRing, selectedEdge, previewEdge, spotlightIds, pathEdgeIds, dial,
    focusedNodeId, relationCaptions, hoveredNodeId, trailLensKeepIds, domeOn } = frame;
  const dialOwns = (frame.realmDial ?? world.dial) != null && dialOwnsFlatPaint({
    graphScene: (frame.realmDial ?? world.dial)?.scene.graph !== undefined,
    hasDial: !domeOn,
    realmActive: !frame.realmDial && (realmDepthById !== null || wardingRing !== null),
    edgeSelected: selectedEdge !== null,
    edgePreviewed: previewEdge !== null,
    trailLensOpen: trailLensKeepIds !== null,
    spotlightActive: spotlightIds !== null && spotlightIds.size > 0 && spotlightRevealsHidden(frame.mapLensKind, spotlightIds.size),
    pathLensActive: pathEdgeIds !== null && pathEdgeIds.size > 0,
    impactLensActive: dial?.impactLens === true,
    focusedIsElement: focusedNodeId !== null && world.nodeById.get(focusedNodeId)?.kind === "element",
    focusedRelationsCaptioned: focusedNodeId !== null && (relationCaptions?.size ?? 0) > 0,
    brushedIsElement: focusedNodeId !== null && hoveredNodeId !== null && world.nodeById.get(hoveredNodeId)?.kind === "element",
  });
  if (!dialOwns) {
    clearDialFrame();
    return false;
  }
  const result = paintOwnedDial(frame);
  if (!result) return false;
  const painted = frame.realmDial ?? world.dial;
  if (painted?.scene.graph) {
    paintFocusLineCaptions(frame, result, painted.model);
    paintLensOverlay(frame, freeRectOf(frame), result.labelBoxes);
    paintVisitTags(frame, freeRectOf(frame), result.labelBoxes);
  }
  return true;
}
