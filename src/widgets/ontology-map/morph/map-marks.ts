import { codedFailure } from "@/shared/lib/failures/failure-code";
import { askRustForFlatLayout, type FlatLayoutSource } from "@/shared/lib/open-vault/flat-layout-client";
import type { HexPlacementRecord } from "@/shared/lib/open-vault/view-layout/hex-layout-wire";
import type { ExpandStructure } from "@/shared/lib/preferences/expand-preferences";
import type { MapLayoutMark, MapLayoutMarkShape, MapLayoutView } from "@/shared/lib/map-canvas/map-layout-morph-store";
import { lastDialFrame } from "../dial/frame/frame";
import { smoothstep } from "../dial/frame/disclosure";
import { dialHubRadiusPx } from "../dial/frame/marks";
import { dialChipRadiusPx, dialDiscRadiusPx } from "../dial/tokens";
import { createMeasureText } from "../dial/fit";
import { readDialTokens } from "../dial/tokens";
import type { DialLabels, DialMemory, DialTokens, DialWorld } from "../dial/dial-shapes";
import { capabilityDiscRadiusPx, graphDiscRadiusPx } from "../flat-graph/marks";
import { readFlatGraphTokens } from "../flat-graph/tokens";
import type { FlatGraphTokens } from "../flat-graph/flat-graph-shapes";
import type { CameraAxes } from "@/shared/lib/map-canvas/camera/camera";
import { measureCanvasInsets, measureEdgeFitObstacle } from "../interaction/free-area";
import type { DomeNodeFrame, DomeRuntime } from "../model/dome-view/runtime";
import { HITTABLE_MIN_TIER_ALPHA } from "../model/visibility/tier-visibility";
import { readHexBoardTokensOrNull } from "../tokens/read-hex-board-tokens";
import type { OntologyMapTokens } from "../tokens/read-map-tokens";
import type { OntologyMapEdge, OntologyMapNode } from "../ui/OntologyMap";
import { computeOverviewCameraTarget, overviewEntryArea } from "../ui/camera/target/fit-targets";
import { lastDrawnNodeAlphas } from "../ui/frame-draw/topology-frame-draw";
import { overviewBoundsFor, overviewFitTokens } from "../ui/camera/topology-overview-fit";
import { readOntologyMapTokensOrNull } from "../tokens/topology-read-tokens";
import { layoutSizeOf } from "../ui/camera/use-topology-viewport-lifecycle";
import { runStepsSliced, type LayoutSteps } from "../ui/world/lifecycle/run-steps-sliced";
import { buildTopologyWorldSteps, type TopologyWorld, type WorldNodeKind } from "../ui/world/topology-world";
import { computeFoldedIds } from "../ui/world/framing/density-fold";
import { dialOverviewFit } from "../ui/world/framing/dial-world-framing";
import { isSpineNode } from "../ui/world/geometry/spine-node";
import { radiusForKind } from "../ui/world/geometry/node-radius";
import { predictHexMarks } from "./hex-marks";
import type { MapLayoutTarget } from "./MapLayoutMorphOverlay";

const FLAT_SHAPE: Readonly<Record<WorldNodeKind, MapLayoutMarkShape>> = {
  project: "hex",
  domain: "square",
  capability: "disc",
  element: "square",
};

function markStyle(kind: WorldNodeKind, tokens: OntologyMapTokens) {
    const fill = { project: tokens.nodeFillProject, domain: tokens.nodeFillDomain, capability: tokens.nodeFillCapability, element: tokens.nodeFillElement }[kind];
  const stroke = { project: tokens.amberHub, domain: tokens.nodeStrokeDomain, capability: tokens.nodeStrokeCapability, element: tokens.nodeStrokeElement }[kind];
  return { shape: FLAT_SHAPE[kind], fill, stroke };
}

function ontologyMapMarks({
  world,
  camera,
  width,
  height,
  tokens, alphaOf,
  domeFrame,
}: {
  world: TopologyWorld;
  camera: CameraAxes;
  width: number;
  height: number;
  tokens: OntologyMapTokens;
  alphaOf: (id: string) => number;
  domeFrame: ReadonlyMap<string, DomeNodeFrame> | null;
}): MapLayoutMark[] {
  const scale = camera.scale.value;
  const marks: MapLayoutMark[] = [];
  for (const node of world.nodes) {
    const frame = domeFrame?.get(node.id);
    const alpha = alphaOf(node.id) * (frame ? frame.a : 1);
    if (alpha <= HITTABLE_MIN_TIER_ALPHA) continue;
    marks.push({
      id: node.id,
      x: (node.x + (frame?.dx ?? 0) - camera.x.value) * scale + width / 2,
      y: (node.y + (frame?.dy ?? 0) - camera.y.value) * scale + height / 2,
      size: radiusForKind(node.kind, tokens) * node.magnitudeScale * (frame?.s ?? 1) * scale,
      ...markStyle(node.kind, tokens),
      alpha,
    });
  }
  return marks;
}

export function readOntologyMapMarks({
  worldRef,
  cameraRef,
  viewportRef,
  domeRuntimeRef, }: {
    worldRef: {
        current: TopologyWorld | null;
    };
    cameraRef: {
        current: CameraAxes;
    };
    viewportRef: {
        current: {
            width: number;
            height: number;
        };
    };
    domeRuntimeRef: {
        current: DomeRuntime | null;
    };
}): MapLayoutMark[] {
  const world = worldRef.current;
  const tokens = readOntologyMapTokensOrNull();
  const { width, height } = viewportRef.current;
  if (!world || !tokens || width <= 0) return [];
  const dial = lastDialFrame();
  if (dial !== null && world.dial) {
    const marks: MapLayoutMark[] = [];
    for (const pick of dial.picks) {
      const node = world.nodeById.get(pick.id);
      const alpha = dial.alphas.get(pick.id) ?? 1;
      if (!node || alpha <= HITTABLE_MIN_TIER_ALPHA) continue;
      marks.push({ id: pick.id, x: pick.x, y: pick.y, size: pick.r, ...markStyle(node.kind, tokens), alpha });
    }
    return marks;
  }
  const dome = domeRuntimeRef.current;
  const drawn = lastDrawnNodeAlphas();
  return ontologyMapMarks({
    world,
    camera: cameraRef.current,
    width,
    height,
    tokens,
    alphaOf: (id) => drawn.get(id) ?? 0,
    domeFrame: dome !== null && dome.rampClock > 0 ? dome.frame : null,
  });
}

function measuredCameraTokens(
  host: HTMLCanvasElement,
  tokens: OntologyMapTokens): OntologyMapTokens & {
    obstacleInsetLeft: number;
    obstacleInsetRight: number;
} {
  const box = host.getBoundingClientRect();
  const measured = measureCanvasInsets(host, { x: box.x, y: box.y, width: box.width, height: box.height });
  return {
    ...tokens,
    safeInsetLeft: Math.max(tokens.safeInsetLeft, measured.left),
    safeInsetRight: Math.max(tokens.safeInsetRight, measured.right),
    obstacleInsetLeft: Math.max(measured.left, measureEdgeFitObstacle(host, "left")?.reach ?? 0),
    obstacleInsetRight: Math.max(measured.right, measureEdgeFitObstacle(host, "right")?.reach ?? 0),
  };
}

const DIAL_DISCS_DRAWN = 0.5;

function dialMarks(world: TopologyWorld, dial: DialWorld, dialTokens: DialTokens, graphTokens: FlatGraphTokens | null, camera: CameraAxes, width: number, height: number, tokens: OntologyMapTokens): MapLayoutMark[] {
  const { model, scene } = dial;
  const s = camera.scale.value;
  const screen = (p: { x: number; y: number;
    }) => ({ x: (p.x - camera.x.value) * s + width / 2, y: (p.y - camera.y.value) * s + height / 2 });
  const marks: MapLayoutMark[] = [];
  const push = (id: string, at: { x: number; y: number;
    }, size: number) => {
    const node = world.nodeById.get(id);
    if (node) marks.push({ id, ...screen(at), size, ...markStyle(node.kind, tokens), alpha: 1 });
  };
  if (scene.graph && graphTokens) {
    const P = graphTokens.paint;
    if (model.projectId) push(model.projectId, scene.positions.get(model.projectId) ?? { x: 0, y: 0 }, graphDiscRadiusPx("project", 0, P, 1));
    for (const c of scene.clusters) {
      push(c.domainId, scene.positions.get(c.domainId) ?? c.chip, graphDiscRadiusPx("domain", 0, P, 1));
      for (const it of c.items) if (model.capabilityById.has(it.id)) push(it.id, scene.positions.get(it.id) ?? it, capabilityDiscRadiusPx(scene.graph, c.domainId, it.elementIds.length, P, s, 1));
    }
    return marks;
  }
  if (model.projectId) push(model.projectId, scene.positions.get(model.projectId) ?? { x: 0, y: 0 }, dialHubRadiusPx(dialTokens, tokens, s));
  const maxItems = Math.max(1, ...scene.clusters.map((c) => c.items.length));
  const discsDrawn = smoothstep(dialTokens.capOnFrom, dialTokens.capOnFull, dialTokens.pitch * s) > DIAL_DISCS_DRAWN;
  for (const c of scene.clusters) {
    push(c.domainId, scene.positions.get(c.domainId) ?? c.chip, dialChipRadiusPx(dialTokens, c.items.length, maxItems));
    if (!discsDrawn) continue;
    for (const it of c.items) if (model.capabilityById.has(it.id)) push(it.id, scene.positions.get(it.id) ?? it, dialDiscRadiusPx(dialTokens, s, it.elementIds.length));
  }
  return marks;
}

function readFlatGraphTokensOrNull(): FlatGraphTokens | null {
  try {
    return readFlatGraphTokens();
  } catch {
    return null;
  }
}

function readDialTokensOrNull(): DialTokens | null {
  try {
    return readDialTokens();
  } catch {
    return null;
  }
}

/**
 * The map's own layout client, so a prediction and the map's build of one picture share one
 * request (`flat-layout-client.ts`); a seeded picture is not the one the map will settle on.
 */
const settledFlatLayout: FlatLayoutSource = (request) =>
  askRustForFlatLayout(request).then((reply) => {
    if (reply.outcome !== "settled") throw codedFailure("layout-failed", "the layout answered its seeded placement");
    return reply;
  });

/** Runs `steps` as the map's world build runs them, sliced on this thread; an abort stops them. */
function layOutPredictedWorld(steps: LayoutSteps<TopologyWorld>, signal: AbortSignal): Promise<TopologyWorld> {
  return new Promise((resolve, reject) => {
    try {
      const cancel = runStepsSliced(steps, resolve, reject);
      signal.addEventListener("abort", () => {
        cancel();
        reject(signal.reason);
      }, { once: true });
    } catch (error) {
      reject(error);
    }
  });
}

function predictOntologyMapMarks({
  nodes,
  edges,
  host,
  tokens,
  expandStructure,
  overviewFit,
  expandedParents,
  dialLabels,
  dialMemory,
  signal,
}: {
  nodes: readonly OntologyMapNode[];
  edges: readonly OntologyMapEdge[];
  host: HTMLCanvasElement;
  tokens: OntologyMapTokens;
  expandStructure: ExpandStructure;
  overviewFit: "spine" | "full";
  expandedParents: ReadonlySet<string>;
  dialLabels?: DialLabels | null;
  dialMemory?: DialMemory | null;
  signal: AbortSignal;
}): Promise<MapLayoutMark[]> | null {
  const box = host.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0 || nodes.length === 0) return null;
  const dialTokens = readDialTokensOrNull();
  const graphTokens = readFlatGraphTokensOrNull();
  const fitTokens = overviewFitTokens(measuredCameraTokens(host, tokens));
  const pad = graphTokens?.paint.domainNamePx ?? 0;
  // The layout size, as the map measures its own viewport, so both ask for one picture.
  const size = layoutSizeOf(host, box);
  const graphAreaPx = graphTokens ? overviewEntryArea(size.width, size.height, fitTokens, { padPx: { left: pad, right: pad, top: pad, bottom: pad } }) : null;
  const dialInput = dialTokens ? { graph: graphTokens, graphAreaPx, labels: dialLabels ?? null, tokens: dialTokens, measureText: createMeasureText(), rememberOrder: false, memory: dialMemory ?? null } : null;
  const steps = buildTopologyWorldSteps(nodes, edges, tokens, expandStructure, dialInput, null, settledFlatLayout);
  return layOutPredictedWorld(steps, signal).then((world) => {
    const bounds = overviewBoundsFor(overviewFit, world, tokens, expandedParents, null);
    const target = computeOverviewCameraTarget(
      bounds,
      box.width,
      box.height,
      fitTokens, world.nodes.length, dialOverviewFit(world));
    const camera: CameraAxes = {
      x: { value: target.tx, velocity: 0 },
      y: { value: target.ty, velocity: 0 },
      scale: { value: target.tscale, velocity: 0 },
    };
    if (world.dial && dialTokens) return dialMarks(world, world.dial, dialTokens, graphTokens, camera, box.width, box.height, tokens);
    const folded = computeFoldedIds(world, expandedParents);
    const drawn = (id: string) => {
      const node = world.nodeById.get(id);
      if (!node) return false;
      if (folded.has(id)) return false;
      return isSpineNode(node) || (node.parentId !== null && expandedParents.has(node.parentId));
    };
    return ontologyMapMarks({ world, camera, width: box.width, height: box.height, tokens, alphaOf: (id) => (drawn(id) ? 1 : 0), domeFrame: null });
  });
}

export interface MapLayoutTargetInput {
  nodes: readonly OntologyMapNode[];
  edges: readonly OntologyMapEdge[];
  hexPlacement: HexPlacementRecord | null;
  hexRelief?: boolean;
  expandStructure: ExpandStructure;
  overviewFit: "spine" | "full";
  expandedParents: ReadonlySet<string>;
  dialLabels?: DialLabels | null;
  dialMemory?: DialMemory | null;
}

/**
 * The marks of `view` as it will open on `host`, on the layout the view asks for itself. Rejects
 * with the layout's code when that gives no settled picture. `signal` stops Flat's sliced build.
 */
export function predictMapLayoutTarget(view: MapLayoutView, input: MapLayoutTargetInput, host: HTMLCanvasElement, signal: AbortSignal): Promise<MapLayoutTarget> | null {
  const tokens = readOntologyMapTokensOrNull();
  if (!tokens) return null;
  const { nodes, edges } = input;
  if (view === "hex") {
    const hexTokens = readHexBoardTokensOrNull();
    if (!hexTokens) return null;
    const marks = predictHexMarks({ nodes, edges, kept: input.hexPlacement, host, tokens: hexTokens, relief: input.hexRelief });
    return marks ? marks.then((placed) => ({ marks: placed, ground: hexTokens.ground })) : null;
  }
  if (view !== "flat") return null;
  const marks = predictOntologyMapMarks({ ...input, host, tokens, signal });
  return marks ? marks.then((placed) => ({ marks: placed, ground: tokens.canvasBgNear })) : null;
}
