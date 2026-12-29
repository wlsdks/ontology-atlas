import { failureCodeOf } from "@/shared/lib/failures/failure-code";
import type { FlatLayoutSource } from "@/shared/lib/open-vault/flat-layout-client";
import type { FlatLayoutReply } from "@/shared/lib/open-vault/flat-layout-wire";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject
} from "react";
import { axesAt, type CameraAxes, type CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import type { DomeRuntime } from "../../../model/dome-view/runtime";
import {
  type SpringOffset,
} from "@/shared/lib/map-canvas/node-spring/release-offsets";
import { ARRIVAL_GLIDE_CONCEPT_CEILING } from "../../../morph/layout-morph";
import { armTierAssembly, carryTierAssembly, claimTierAssembly, FLAT_TIER_TIMING, isTierAssembling, settleTierAssembly, TIER_ASSEMBLE_TOTAL_MS } from "../../../morph/tier-assembly";
import { createForceSimulation, type ForceSimulation } from "../../../interaction/drag-relaxation/force-simulation";
import { createHomeGlide, createHomeSpring, type HomeSpringState } from "../../../model/layout/relayout-home";
import type { OntologyMapTokens } from "../../../tokens/read-map-tokens";
import { sameCameraTarget, type SelectionCamera } from "../../../model/camera/flat-selection-camera";
import { holdNamedExtent } from "../../camera/branch-frame/named-extent";
import { hasAnyNodeOnScreen } from "../../camera/topology-camera-math";
import { computeOverviewCameraTarget, computeOverviewFitScale, overviewEntryArea, overviewStaysInView } from "../../camera/target/fit-targets";
import { layoutSizeOf } from "../../camera/use-topology-viewport-lifecycle";
import type { UseTopologyLoopArgs } from "../../loop/topology-loop-contract";
import {
  overviewBoundsFor,
  foldedPanelTokens,
  overviewFitTokens
} from "../../camera/topology-overview-fit";
import type { NodeDragState } from "../../input/topology-pointer-types";
import type { PointerMachineState } from "@/shared/lib/map-canvas/pointer/pointer-state-machine";
import { applyWorldPatch, carryNames, differsInMarksOnly, forgetDrawnNames, planWorldPatch } from "../assembly/patch-world";
import type { RealmRuntimeData } from "../realm/topology-realm-runtime";
import { readOntologyMapTokensOrNull } from "../../../tokens/topology-read-tokens";
import { withOpenBranch } from "../realm/branch-model";
import { buildTopologyWorldSteps, type TopologyWorld } from "../topology-world";
import { dialOverviewFit } from "../framing/dial-world-framing";
import { recomputeWorldGeometry } from "../geometry/world-geometry";
import { CrowdedSettle } from "./crowded-settle";
import { endProjectExit, isLeaving, startProjectExit } from "./project-exit";
import { runStepsSliced } from "./run-steps-sliced";
import { announceWorldSwap, isWorldBuilding, markWorldBuilding } from "./world-swap";
import type { FlatPlacedStore } from "../../loop/topology-loop-contract";
import { createMeasureText } from "../../../dial/fit";
import { readDialTokens } from "../../../dial/tokens";
import type { MapModelSource } from "../../../model/map-model";
import type { RadialLayoutSource } from "../../../model/layout/layout";
import { createRunningLayouts } from "../../../flat-graph/running-layout";
import type { ArrivalMotion } from "../../../flat-graph/arrival/arrival-motion";
import { lastDrawnMarks, lastDrawnNameBoxes } from "../../../flat-graph/arrival/arrival-plan";
import { mapChangeOf } from "../../../flat-graph/arrival/map-change";
import { readAgentMarks } from "../../../model/ambient/agent-marks/agent-marks-store";
import { carryDrawnMarks } from "../../../flat-graph/frame/plan";
import { FLAT_MOTION } from "../../../flat-graph/motion";
import { claimFlatGraphFolder, forgetFlatGraphPlaces, settleFlatGraph } from "../../../flat-graph/scene";
import { heldMapGraph, holdMapGraph } from "@/shared/lib/open-vault/view-layout/map-graph";
import { readFlatGraphTokens } from "../../../flat-graph/tokens";
import { labelFontFamily } from "../../../render/labels";
import type { FlatGraphTokens } from "../../../flat-graph/flat-graph-shapes";
import { createDialPlacement, dialPlacementLine, dialPlacementOf, setDialPlacement, type DialPlacementState } from "../../../dial/placement";
import type { DialLabels, DialWorld, DialWorldInput } from "../../../dial/dial-shapes";
import { holdFor, type CancelDelay } from "@/shared/lib/scheduling/delays";
import { whenIdle } from "@/shared/lib/scheduling/when-idle";
import type { HeldCameraSeam } from "../../camera/held-camera";
import { leftViewStands } from "../../camera/left-view";
import { measureTalkReach } from "../../../interaction/free-area";

interface Dependencies {
  worldRef: RefObject<TopologyWorld | null>;
  viewportRef: RefObject<{ width: number; height: number; dpr: number; }>;
  cameraRef: RefObject<CameraAxes>;
    overviewFitRef: RefObject<"full" | "spine">;
  focusedSlugRef: RefObject<string | null>;
  expandedParentsRef: RefObject<ReadonlySet<string>>;
  clusteredIdsRef: RefObject<ReadonlySet<string>>;
  cameraTokens: <T extends { safeInsetLeft: number; safeInsetRight: number; }>(tokens: T) => T;
  cameraTargetRef: RefObject<CameraTarget>;
  userDrivenCameraRef: RefObject<boolean>;
  hasInitializedRef: RefObject<boolean>;
  domeRuntimeRef: RefObject<DomeRuntime | null>;
  overviewScaleRef: RefObject<number>;
  cameraAngularFreqRef: RefObject<number | null>;
  pendingSpotlightFitRef: RefObject<boolean>;
  runSpotlightFitRef: RefObject<(() => boolean) | null>;
  containerRef: RefObject<HTMLDivElement | null>;
  nodes: UseTopologyLoopArgs["nodes"];
  edges: UseTopologyLoopArgs["edges"];
  previousNodeIdsRef: RefObject<Set<string>>;
  appearRef: RefObject<Map<string, number>>;
  bornNodeIdsRef: RefObject<Set<string>>;
  hasDependsEdgesRef: RefObject<boolean>;
  hasContainsEdgesRef: RefObject<boolean>;
  lastActiveMsRef: RefObject<number>;
  simRef: RefObject<ForceSimulation | null>;
  nodeDragRef: RefObject<NodeDragState | null>;
  pointerMachineRef: RefObject<PointerMachineState>;
  realmDataRef: RefObject<RealmRuntimeData | null>;
  heatRef: RefObject<number>;
  dragAffectedSetRef: RefObject<{ draggedId: string; oneHop: ReadonlySet<string>; twoHop: ReadonlySet<string>; } | null>;
  dragStartPosRef: RefObject<{ x: number; y: number; } | null>;
  dragTugOffsetsRef: RefObject<Map<string, SpringOffset>>;
  homeSpringsRef: RefObject<Map<string, HomeSpringState>>;
  homingActiveRef: RefObject<boolean>;
  homeTargetOverrideRef: RefObject<ReadonlyMap<string, { x: number; y: number; }> | null>;
  previousPinnedNodeIdRef: RefObject<string | null>;
  onVisibleCountChange: ((visible: number) => void) | undefined;
  onGraphStatsChange: ((stats: { nodes: number; relations: number; }) => void) | undefined;
  dataSourceKey: string | null;
  isAside: boolean;
  /** Counts the person's presses of Arrange again. */
  relayoutToken: number;
  assembleOnOpen: boolean;
  arrivingDocuments: number;
  fittedDataSourceKeyRef: RefObject<string | null>;
    pendingFlatCameraRef: RefObject<{ target: CameraTarget; overviewScale: number; gestureRevision: number; userDriven: boolean; } | null>;
  dialLabels: DialLabels | null;
  flatPlacedStore: FlatPlacedStore | null;
  loadProgress: { read: number; total: number;
    } | null;
  placingTierRead: boolean;
  /** The branch the person has open, whose own model a new world brings along. */
  openBranchRootRef: RefObject<string | null>;
  flatLayoutSource: FlatLayoutSource;
  mapModelSource: MapModelSource;
  radialLayoutSource: RadialLayoutSource;
  view3dRef: RefObject<boolean>;
  onArrangeFailureChange: (failure: ArrangeFailure | null) => void;
  /** The reopened camera every automatic fit lands on until the person moves the map. */
  heldCamera: HeldCameraSeam;
  selectionCameraRef: RefObject<SelectionCamera | null>;
  talkReachRef: RefObject<number>;
  cameraGestureRevisionRef: RefObject<number>;
  focusLeashPxRef: RefObject<{ x: number; y: number } | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  arrivalMotion: ArrivalMotion;
  agentMarksFolder: string | null;
  lastInputMsRef: RefObject<number>;
}

/** The settle after the tier assembly before the drag simulation is built. */
const SIM_AFTER_ASSEMBLY_MS = 400;

/** World units a concept may stand off its place and still rest there, as `dialReleaseHoming` reads a release. */
const RESTS_HOME_WITHIN = 0.5;

/**
 * The codes a layout that gave no picture rejects with (`flat-layout-client.ts`); `cancelled` is
 * the deadline of the page's newest request.
 */
const LAYOUT_FAILURE_CODES: ReadonlySet<string> = new Set(["cancelled", "layout-malformed", "layout-failed", "no-runtime"]);

/** A newer request of the page outdated this layout: nothing failed, and its answer is the newer one's. */
const OUTDATED_CODE = "outdated";

/** The code a reply with the seeded placement shows: the layout ran and failed (`wire/mod.rs`). */
const SEEDED_CODE = "layout-failed";

/** A layout that gave no settled picture: its code, and the request to arrange the map again. */
export interface ArrangeFailure {
  code: string;
  arrangeAgain: () => void;
}

/** What decides a world beside its lists. */
interface BuildInputs {
  labels: DialLabels | null;
  arrangeAttempt: number;
  source: string | null;
  arriving: boolean;
  placingTierRead: boolean;
}

/**
 * The build the last graph started. One save reaches the map as several lists: the new concept, then
 * what Rust answers about it (changed since the baseline, how much each domain holds). While the
 * lists differ in those marks alone the build goes on, and its world takes the newest ones as it lands.
 */
interface RunningBuild {
  inputs: BuildInputs;
  built: Pick<Dependencies, "nodes" | "edges">;
  newest: Pick<Dependencies, "nodes" | "edges">;
  /** False once its world is drawn or it gave none. */
  running: boolean;
  cancel(): void;
}

function goesOn(build: RunningBuild, inputs: BuildInputs, lists: RunningBuild["newest"]): boolean {
  return build.running && !inputs.arriving
    && (Object.keys(inputs) as (keyof BuildInputs)[]).every((key) => build.inputs[key] === inputs[key])
    && differsInMarksOnly(build.built, lists);
}

type GraphArea = (graph: FlatGraphTokens) => { width: number; height: number } | null;

/** The drawn world and the inputs it was built from. */
interface DrawnWorld {
  world: TopologyWorld;
  nodes: Dependencies["nodes"];
  edges: Dependencies["edges"];
  labels: DialLabels | null;
  arrangeAttempt: number;
  held: number;
  outcome: FlatLayoutReply["outcome"];
  /** Names were written into it that its layout kept no room for, so only a whole build may follow. */
  unfitted: boolean;
}

/** No folder is named this, so nothing remembered answers to it and nothing is remembered under it. */
const NO_FOLDER = "";

function dialWorldInput(folder: string | null, labels: DialLabels | null, areaOf: GraphArea): DialWorldInput | null {
  try {
    const graph = readFlatGraphTokens();
    return { folder, graph, graphAreaPx: areaOf(graph), labels, tokens: readDialTokens(), measureText: createMeasureText() };
  } catch {
    return null;
  }
}

export function useTopologyWorldLifecycle({
  worldRef,
  viewportRef,
  cameraRef, overviewFitRef, focusedSlugRef,
  expandedParentsRef,
  clusteredIdsRef,
  cameraTokens,
  cameraTargetRef,
  userDrivenCameraRef,
  hasInitializedRef,
  domeRuntimeRef,
  overviewScaleRef,
  cameraAngularFreqRef,
  pendingSpotlightFitRef,
  runSpotlightFitRef,
  containerRef,
  nodes,
  edges,
  previousNodeIdsRef,
  appearRef,
  bornNodeIdsRef,
  hasDependsEdgesRef,
  hasContainsEdgesRef,
  lastActiveMsRef,
  simRef,
  nodeDragRef,
  pointerMachineRef,
  realmDataRef,
  heatRef,
  dragAffectedSetRef,
  dragStartPosRef,
  dragTugOffsetsRef,
  homeSpringsRef,
  homingActiveRef,
  homeTargetOverrideRef,
  previousPinnedNodeIdRef,
  onVisibleCountChange,
  onGraphStatsChange,
  dataSourceKey,
  isAside,
  relayoutToken,
  assembleOnOpen,
  arrivingDocuments,
  fittedDataSourceKeyRef,
  pendingFlatCameraRef,
  dialLabels,
  flatPlacedStore,
  loadProgress,
  placingTierRead,
  openBranchRootRef,
  flatLayoutSource,
  mapModelSource,
  radialLayoutSource,
  view3dRef,
  onArrangeFailureChange,
  heldCamera,
  selectionCameraRef,
  talkReachRef,
  cameraGestureRevisionRef,
  focusLeashPxRef,
  canvasRef,
  arrivalMotion,
  agentMarksFolder,
  lastInputMsRef,
}: Dependencies) {
  const arriving = arrivingDocuments > 0;
  const arrivingRef = useRef(arriving);
  const arrivalStillRef = useRef(false);
  const arrivalGlideRef = useRef(false);
  const [dialPlacement] = useState(createDialPlacement);
  const placementStateRef = useRef<DialPlacementState>("settled");
  const pendingSimRef = useRef<{ world: TopologyWorld; nodes: { id: string; x: number; y: number;
        }[];
        edges: {
            source: string;
            target: string;
        }[];
    } | null>(null);
  const buildPendingSim = useCallback(() => {
    const pending = pendingSimRef.current;
    pendingSimRef.current = null;
    if (pending && worldRef.current === pending.world && simRef.current === null) simRef.current = createForceSimulation(pending.nodes, pending.edges);
  }, [simRef, worldRef]);
  const drawnRef = useRef<DrawnWorld | null>(null);
  const [runningLayouts] = useState(createRunningLayouts);
  /** Names were written into the drawn world and no face has finished loading since. */
  const namesAwaitFaceRef = useRef(false);

  /**
   * The reopened camera of the view drawn, or null. A flat one that shows no concept once the whole
   * folder is read is let go; a part still arriving may not have reached it yet. A Neural one is in
   * the cloud's units, so its first fit checks it against the cloud (`topology-dome-frame-stage.ts`).
   */
  const heldThatShows = useCallback((world: TopologyWorld, width: number, height: number): CameraTarget | null => {
    const held = heldCamera.target();
    if (held === null || view3dRef.current || arrivingRef.current) return held;
    if (hasAnyNodeOnScreen(axesAt(held), width, height, world.nodes)) return held;
    heldCamera.letGo();
    return null;
  }, [heldCamera, view3dRef]);

  const rescueCameraIfEverythingOffscreen = useCallback((tokens: OntologyMapTokens) => {
    const world = worldRef.current;
    const { width, height } = viewportRef.current;
    if (!world || width <= 0 || height <= 0) return;
    // The frame stage keeps a concept of an active dome in view; the Flat places and overview here are not what it draws.
    if (domeRuntimeRef.current?.active) return;
    // A reopened Neural camera is in the cloud's units, not these places; its first fit checks it.
    if (heldCamera.target() !== null && view3dRef.current) return;
    if (hasAnyNodeOnScreen(cameraRef.current, width, height, world.nodes)) return;
    // A reopened camera that shows nothing is no place to come back to.
    heldCamera.letGo();
    const fitBounds = overviewBoundsFor(overviewFitRef.current, world, tokens, expandedParentsRef.current, clusteredIdsRef.current);
    const target = computeOverviewCameraTarget(
      fitBounds,
      width,
      height,
      overviewFitTokens(cameraTokens(tokens)), world.nodes.length, dialOverviewFit(world));
    cameraTargetRef.current = { tx: target.tx, ty: target.ty, tscale: target.tscale };
    userDrivenCameraRef.current = false;
  }, [cameraRef, cameraTargetRef, cameraTokens, clusteredIdsRef, domeRuntimeRef, expandedParentsRef, heldCamera, overviewFitRef, userDrivenCameraRef, view3dRef, viewportRef, worldRef]);

  /** A map that shows all it holds opens with room for its names; one that opens on its main lines keeps its own room for them. */
  const makeRoomForNames = useCallback((world: TopologyWorld, tokens: OntologyMapTokens) => {
    if (overviewFitRef.current === "full") holdNamedExtent(world, focusedSlugRef.current, viewportRef.current, overviewFitTokens(cameraTokens(tokens)));
  }, [cameraTokens, focusedSlugRef, overviewFitRef, viewportRef]);

  const trySnapInitialCamera = useCallback((tokens: OntologyMapTokens) => {
    if (hasInitializedRef.current) return;
    const world = worldRef.current;
    const { width, height } = viewportRef.current;
    if (!world || width <= 0 || height <= 0) return;
    const talk = canvasRef.current ? measureTalkReach(canvasRef.current) : 0;
    talkReachRef.current = talk;
    makeRoomForNames(world, tokens);
    // An active dome has fitted the camera itself and keeps the structure where it stands across a
    // rebuilt world; a flat fit here would land the 3D entry on the flat overview.
    if (domeRuntimeRef.current?.active) {
      hasInitializedRef.current = true;
      return;
    }
    // A map the person comes back to opens on the camera they left, and one reopened on its stored camera.
    const left = heldCamera.left();
    const back = left !== null && leftViewStands(left, { width, height, talk, concepts: world.nodes.length }) ? left : null;
    if (back === null) heldCamera.forgetLeft();
    const fitBounds = overviewBoundsFor(overviewFitRef.current, world, tokens, expandedParentsRef.current, clusteredIdsRef.current);
    const measured = overviewFitTokens(cameraTokens(tokens));
    // Coming back to a selection finds its panel open: the overview it returns to is the one without it.
    const measuredTokens = back?.slug ? foldedPanelTokens(tokens, measured, canvasRef.current) : measured;
    const dialFit = dialOverviewFit(world);
    const overview = computeOverviewCameraTarget(
      fitBounds,
      width,
      height,
      measuredTokens,
      world.nodes.length,
      dialFit);
    const target = back?.camera ?? heldThatShows(world, width, height) ?? overview;
    cameraRef.current = axesAt(target);
    cameraTargetRef.current = target;
    userDrivenCameraRef.current = back?.userDriven ?? false;
    if (back !== null) {
      focusLeashPxRef.current = back.leash;
      selectionCameraRef.current = back.selection && { ...back.selection.memory, gesture: back.selection.untouched ? cameraGestureRevisionRef.current : -1 };
    }
    const sameRoom = back !== null && back.fitted.width === width && back.fitted.height === height && back.fitted.talk === talk;
    overviewScaleRef.current = sameRoom ? back.overviewScale : computeOverviewFitScale(
      fitBounds,
      width,
      height,
      measuredTokens,
      world.nodes.length,
      dialFit);
    cameraAngularFreqRef.current = tokens.cameraSpringAngFreqTransition;
    hasInitializedRef.current = true;
    if (pendingSpotlightFitRef.current && runSpotlightFitRef.current?.()) {
      pendingSpotlightFitRef.current = false;
    }
  }, [cameraAngularFreqRef, cameraGestureRevisionRef, cameraRef, canvasRef, cameraTargetRef, cameraTokens, clusteredIdsRef, expandedParentsRef, domeRuntimeRef, focusLeashPxRef, hasInitializedRef, heldCamera, heldThatShows, makeRoomForNames, selectionCameraRef, overviewFitRef, overviewScaleRef, pendingSpotlightFitRef, runSpotlightFitRef, talkReachRef, userDrivenCameraRef, viewportRef, worldRef]);

  /** The camera target that fits `world`'s overview in the free map, and the scale that anchors zoom there. */
  const overviewFitOf = useCallback((world: TopologyWorld, tokens: OntologyMapTokens, width: number, height: number) => {
    const fitBounds = overviewBoundsFor(overviewFitRef.current, world, tokens, expandedParentsRef.current, clusteredIdsRef.current);
    const measuredTokens = overviewFitTokens(cameraTokens(tokens));
    const dialFit = dialOverviewFit(world);
    return {
      target: computeOverviewCameraTarget(fitBounds, width, height, measuredTokens, world.nodes.length, dialFit),
      scale: computeOverviewFitScale(fitBounds, width, height, measuredTokens, world.nodes.length, dialFit),
    };
  }, [cameraTokens, clusteredIdsRef, expandedParentsRef, overviewFitRef]);

  /** Aims the camera at `world`'s overview unless a gesture or the dome owns it; `still` lands it this frame, otherwise its spring carries it there. */
  const aimOverview = useCallback((world: TopologyWorld, tokens: OntologyMapTokens, still: boolean) => {
    const { width, height } = viewportRef.current;
    if (userDrivenCameraRef.current || domeRuntimeRef.current?.active || width <= 0 || height <= 0) return;
    const { target: overview, scale } = overviewFitOf(world, tokens, width, height);
    // The progressive map's refits keep a reopened camera where it stands.
    const target = heldThatShows(world, width, height) ?? overview;
    cameraTargetRef.current = target;
    overviewScaleRef.current = scale;
    if (still) cameraRef.current = axesAt(target);
  }, [cameraRef, cameraTargetRef, domeRuntimeRef, heldThatShows, overviewFitOf, overviewScaleRef, userDrivenCameraRef, viewportRef]);

  /** The overview kept through a rebuild that still fitted in it, in the window it was kept for; no world drawn since has it as its own. */
  const keptOverviewRef = useRef<{ target: CameraTarget; width: number; height: number } | null>(null);

  /** Whether the camera still rests where `world`'s overview, or one kept since, put it: no gesture, selection or lens has framed anything else. */
  const restsOnOverviewOf = (world: TopologyWorld, tokens: OntologyMapTokens) => {
    const { width, height } = viewportRef.current;
    if (userDrivenCameraRef.current || width <= 0 || height <= 0) return false;
    const kept = keptOverviewRef.current;
    if (kept?.width === width && kept.height === height && sameCameraTarget(cameraTargetRef.current, kept.target)) return true;
    return sameCameraTarget(cameraTargetRef.current, overviewFitOf(world, tokens, width, height).target);
  };

  /** Follows a rebuilt `world` from an overview at rest: the camera stays while it still shows the whole map at more than half the size a fit gives it, so one concept that comes or goes moves nothing on screen and a map most of which left is not kept small. */
  const followOverview = (world: TopologyWorld, tokens: OntologyMapTokens) => {
    const { width, height } = viewportRef.current;
    const target = cameraTargetRef.current;
    const bounds = overviewBoundsFor(overviewFitRef.current, world, tokens, expandedParentsRef.current, clusteredIdsRef.current);
    const shrunk = target.tscale < overviewFitOf(world, tokens, width, height).target.tscale / 2;
    if (!shrunk && overviewStaysInView(bounds, target, width, height, overviewFitTokens(cameraTokens(tokens)), dialOverviewFit(world))) {
      keptOverviewRef.current = { target: { ...target }, width, height };
      return;
    }
    aimOverview(world, tokens, false);
    // Concepts that travel there change the drawn bounds the overview is measured from, so what was aimed is kept.
    keptOverviewRef.current = domeRuntimeRef.current?.active ? null : { target: { ...cameraTargetRef.current }, width, height };
    cameraAngularFreqRef.current = tokens.cameraSpringAngFreqTransition;
  };

  /**
   * Lets every concept whose place in `world` is not where it was last drawn travel there, one already
   * travelling at its own speed; the others, and a concept the map did not have, stand at their places.
   * Past the arrival's ceiling nothing travels. The frame places them at once under reduced motion. O(nodes + edges).
   */
  const travelToPlaces = (previousWorld: TopologyWorld, world: TopologyWorld, tokens: OntologyMapTokens, inFlight: ReadonlyMap<string, HomeSpringState>, settles = false) => {
    const now = performance.now();
    const springs = new Map<string, HomeSpringState>();
    for (const node of world.nodes) {
      const before = previousWorld.nodeById.get(node.id);
      if (!before || Math.hypot(before.x - node.x, before.y - node.y) <= RESTS_HOME_WITHIN) continue;
      const flying = inFlight.get(node.id);
      // A glide's time is fixed to the place it was bound for, so a new place starts from where it stands.
      springs.set(node.id, settles ? createHomeGlide(before.x, before.y, now) : flying && !flying.glide ? flying : createHomeSpring(before.x, before.y));
    }
    if (springs.size === 0 || springs.size > ARRIVAL_GLIDE_CONCEPT_CEILING) return;
    for (const node of world.nodes) {
      if (!springs.has(node.id)) continue;
      const before = previousWorld.nodeById.get(node.id)!;
      node.x = before.x;
      node.y = before.y;
    }
    recomputeWorldGeometry(world, tokens);
    homeSpringsRef.current = springs;
    homingActiveRef.current = true;
  };

  /** Concepts replaced the fitted ones while no source was named; the source named next is theirs and owes them the opening fit. */
  const unnamedConceptsRef = useRef(false);

  // A reopened folder's concepts can reach the map before its key; the key then claims the fit the
  // rebuild would have made, and the camera glides there from the frames already drawn.
  const claimUnnamedFit = useCallback((key: string | null) => {
    if (key === null || !unnamedConceptsRef.current) return;
    unnamedConceptsRef.current = false;
    if (key === fittedDataSourceKeyRef.current) return;
    fittedDataSourceKeyRef.current = key;
    pendingFlatCameraRef.current = null;
    const world = worldRef.current;
    const tokens = readOntologyMapTokensOrNull();
    if (!world || !tokens) return;
    aimOverview(world, tokens, false);
    cameraAngularFreqRef.current = tokens.cameraSpringAngFreqTransition;
    lastActiveMsRef.current = performance.now();
  }, [aimOverview, cameraAngularFreqRef, fittedDataSourceKeyRef, lastActiveMsRef, pendingFlatCameraRef, worldRef]);
  const claimSource = useCallback((key: string | null) => {
    if (key !== null && worldRef.current) claimTierAssembly(worldRef.current, key);
    const dial = key === null ? null : worldRef.current?.dial;
    if (dial && placementStateRef.current === "settled") flatPlacedStore?.markPlaced();
  }, [flatPlacedStore, worldRef]);

  // The source key last applied to a world; one named while a build is in flight waits for its swap.
  const appliedKeyRef = useRef<string | null>(null);
  const applySource = useCallback((key: string | null) => {
    appliedKeyRef.current = key;
    claimUnnamedFit(key);
    claimSource(key);
  }, [claimSource, claimUnnamedFit]);
  const [, setBuildFailure] = useState<null>(null);
  const [arrangeAttempt, setArrangeAttempt] = useState(0);
  const runningBuildRef = useRef<RunningBuild | null>(null);
  const agentFolderRef = useLatestRef(agentMarksFolder);
  const [crowdedSettle] = useState(() => new CrowdedSettle());
  useEffect(() => () => crowdedSettle.stop(), [crowdedSettle, dataSourceKey]);
  /** Builds the folder moved past while they went on with newer lists; each is started again. */
  const [movedPast, setMovedPast] = useState(0);
  // Before the building effect, so a remounted map starts its own build.
  useEffect(() => () => {
    runningBuildRef.current?.cancel();
    runningBuildRef.current = null;
  }, []);
  const arrangedForTokenRef = useRef(relayoutToken);
  const arrangingAfreshRef = useRef(false);
  // Before the building effect, whose next layout then starts from no remembered place.
  useEffect(() => {
    if (relayoutToken === arrangedForTokenRef.current) return;
    arrangedForTokenRef.current = relayoutToken;
    if (!worldRef.current?.dial?.scene.graph || view3dRef.current || realmDataRef.current !== null) return;
    forgetFlatGraphPlaces();
    arrangingAfreshRef.current = true;
    setArrangeAttempt((attempt) => attempt + 1);
  }, [realmDataRef, relayoutToken, view3dRef, worldRef]);
  const latest = useLatestRef({ nodes, edges, onGraphStatsChange, onVisibleCountChange, dataSourceKey, loadProgress, applySource, flatLayoutSource, mapModelSource, radialLayoutSource, onArrangeFailureChange });
  useEffect(() => {
    const live = latest.current;
    const inputs: BuildInputs = { labels: dialLabels, arrangeAttempt, source: dataSourceKey, arriving, placingTierRead };
    const earlier = runningBuildRef.current;
    if (earlier && goesOn(earlier, inputs, { nodes, edges })) {
      earlier.newest = { nodes, edges };
      // What it still asks Rust is asked about the folder as it is now: these are the same concepts.
      const held = heldMapGraph(nodes);
      if (held) holdMapGraph(earlier.built.nodes, held);
      return undefined;
    }
    earlier?.cancel();
    runningBuildRef.current = null;
    const tokens = readOntologyMapTokensOrNull();
    if (!tokens) return undefined;
    containerRef.current?.setAttribute(
      "data-stage-pan-click-cancel-px",
      String(tokens.hysteresisPx));
    if (dataSourceKey !== null) claimFlatGraphFolder(dataSourceKey);
    const placesOf = isAside ? NO_FOLDER : dataSourceKey;
    const placedStore = dataSourceKey === null ? null : flatPlacedStore;
    const placedBefore = placedStore?.placedBefore() ?? false;
    let placed = { state: "settled" as DialPlacementState, held: 0 };
    const placeDial = (model: Parameters<typeof dialPlacement.next>[0]["model"]) => {
      const step = dialPlacement.next({ model, reading: arriving, capabilityTierRead: placingTierRead, placedBefore });
      placed = { state: step.state, held: step.held };
      return step.model;
    };
    const graphArea: GraphArea = (graph) => {
      const measured = viewportRef.current;
      const container = containerRef.current;
      const size = measured.width > 0 && measured.height > 0 ? measured : container ? layoutSizeOf(container) : null;
      if (!size || size.width <= 0 || size.height <= 0) return null;
      const pad = graph.paint.domainNamePx;
      // A concept's panel does not count: a map built beside one is the map the person sees once it closes.
      const area = foldedPanelTokens(tokens, overviewFitTokens(cameraTokens(tokens)), canvasRef.current);
      return overviewEntryArea(size.width, size.height, area, { padPx: { left: pad, right: pad, top: pad, bottom: pad } });
    };
    const reportFailure = (failure: ArrangeFailure | null) => latest.current.onArrangeFailureChange(failure);
    let outcome: FlatLayoutReply["outcome"] = "settled";
    const recordingSource: FlatLayoutSource = (request) => live.flatLayoutSource(request).then((reply) => {
      outcome = reply.outcome;
      return reply;
    });
    const arrangeAgain = () => {
      reportFailure(null);
      setArrangeAttempt((attempt) => attempt + 1);
    };
    let simTask: CancelDelay | undefined;
    const applyPlacement = (dial: DialWorld) => {
      setDialPlacement(dial, { ...placed, progress: latest.current.loadProgress });
      if (placed.state === "settled") placedStore?.markPlaced();
      if (dial.scene.graph && outcome === "settled") settleFlatGraph(placesOf, dial.model, dial.scene.graph, placed.state, labelFontFamily());
    };
    const drawn = drawnRef.current;
    // A read that ends on the graph the provisional map drew, with no ring held back, changes only
    // the placement: the drawn world settles where it stands instead of being built again.
    if (!arriving && drawn?.world === worldRef.current && drawn.world.dial && placementStateRef.current === "provisional" && drawn.held === 0
      && drawn.outcome === "settled" && drawn.nodes === nodes && drawn.edges === edges
      && drawn.labels === dialLabels && drawn.arrangeAttempt === arrangeAttempt) {
      placeDial(drawn.world.dial.model);
      placementStateRef.current = placed.state;
      applyPlacement(drawn.world.dial);
      arrivingRef.current = false;
      lastActiveMsRef.current = performance.now();
      // Nothing assembles here: the simulation a drag needs is built when the page is idle, or by the first press.
      return whenIdle(buildPendingSim);
    }
    // The same concepts joined the same way: the drawn world takes the new names and flags where it
    // stands, so nothing glides, the camera rests and a node in the hand stays in it. Whatever this
    // cannot prove, another folder, an open branch's names or a map not settled yet, is built whole.
    if (!arriving && !arrivingRef.current && drawn && drawn.world === worldRef.current && placementStateRef.current === "settled"
      && drawn.held === 0 && drawn.outcome === "settled" && !drawn.unfitted
      && drawn.labels === dialLabels && drawn.arrangeAttempt === arrangeAttempt && appliedKeyRef.current === dataSourceKey) {
      const patch = planWorldPatch(drawn.world, drawn, { nodes, edges });
      if (patch && !(patch.renamed && realmDataRef.current !== null)) {
        applyWorldPatch(drawn.world, { nodes, edges }, patch);
        if (patch.renamed) namesAwaitFaceRef.current = true;
        drawnRef.current = { ...drawn, nodes, edges };
        reportFailure(null);
        lastActiveMsRef.current = performance.now();
        return whenIdle(buildPendingSim);
      }
    }
    /** The world on screen stays for now: its concepts still take their new names. */
    const nameDrawnWorld = () => {
      const shown = drawnRef.current;
      if (!shown || shown.world !== worldRef.current) return;
      const named = carryNames(shown.world, realmDataRef.current?.dial, shown.nodes, nodes);
      if (!named) return;
      drawnRef.current = { ...shown, nodes: named, unfitted: true };
      namesAwaitFaceRef.current = true;
      lastActiveMsRef.current = performance.now();
    };
    const settling = crowdedSettle.due;
    const swapIn = (world: TopologyWorld) => {
      markWorldBuilding(worldRef, false);
      build.running = false;
      const marks = build.newest === build.built ? null : planWorldPatch(world, build.built, build.newest);
      if (marks) applyWorldPatch(world, build.newest, marks);
      // A world that cannot take the newest marks is drawn as what it was built from, and built again.
      const drawnLists = marks ? build.newest : build.built;
      if (drawnLists !== build.newest) setMovedPast((count) => count + 1);
      const glidingFromArrival = arrivalGlideRef.current && homingActiveRef.current;
      const firstPlacement = world.dial != null && placementStateRef.current === "reading" && placed.state !== "reading";
      placementStateRef.current = placed.state;
      if (world.dial) applyPlacement(world.dial);
      drawnRef.current = { world, ...drawnLists, labels: dialLabels, arrangeAttempt, held: placed.held, outcome, unfitted: false };
      const crowdedOnTheWay = runningLayouts.drawn().filter((id) => world.nodeById.has(id));
      const previousWorld = worldRef.current;
      // The open folder's world is rebuilt as its files change, an agent's writes among them; a camera
      // still on the old overview follows to the new one once a grown map would spill past the free map.
      const overviewHeld = previousWorld !== null && hasInitializedRef.current && restsOnOverviewOf(previousWorld, tokens);
      worldRef.current = world;
      makeRoomForNames(world, tokens);
      const drawnMarks = lastDrawnMarks();
      let armAssembly = previousNodeIdsRef.current.size === 0 && dataSourceKey === null;
      let conceptsReplaced = false;
      {
        const previousIds = previousNodeIdsRef.current;
        const appear = appearRef.current;
        const isFirstBuild = previousIds.size === 0;
        const nextIds = new Set<string>();
        for (const n of world.nodes) {
          nextIds.add(n.id);
          if (isFirstBuild || previousIds.has(n.id)) {
            if (!appear.has(n.id)) appear.set(n.id, 1);
          } else {
            appear.set(n.id, 0);
            bornNodeIdsRef.current.add(n.id);
            conceptsReplaced = true;
          }
        }
        if (!isFirstBuild && nextIds.size !== previousIds.size) conceptsReplaced = true;
        for (const id of [...appear.keys()]) if (!nextIds.has(id)) appear.delete(id);
        for (const id of [...bornNodeIdsRef.current]) if (!nextIds.has(id)) bornNodeIdsRef.current.delete(id);
        previousNodeIdsRef.current = nextIds;
      }
      hasDependsEdgesRef.current = world.edges.some((e) => e.kind === "depends");
      hasContainsEdgesRef.current = world.edges.some((e) => e.kind === "contains");
      simRef.current = null;
      pendingSimRef.current = {
        world,
        nodes: world.nodes.map((n) => ({ id: n.id, x: n.x, y: n.y })),
        edges: world.edges.map((e) => ({ source: e.sourceId, target: e.targetId })),
      };
      simTask = holdFor(buildPendingSim, TIER_ASSEMBLE_TOTAL_MS + SIM_AFTER_ASSEMBLY_MS);
      nodeDragRef.current = null;
      heatRef.current = 0;
      dragAffectedSetRef.current = null;
      dragStartPosRef.current = null;
      dragTugOffsetsRef.current.clear();
      const inFlight = homeSpringsRef.current;
      homeSpringsRef.current = new Map();
      homingActiveRef.current = false;
      homeTargetOverrideRef.current = null;
      previousPinnedNodeIdRef.current = null;
      live.onVisibleCountChange?.(live.nodes.length);
      live.onGraphStatsChange?.({ nodes: live.nodes.length, relations: live.edges.length });
      if (dataSourceKey !== null && dataSourceKey !== fittedDataSourceKeyRef.current) {
        fittedDataSourceKeyRef.current = dataSourceKey;
        pendingFlatCameraRef.current = null;
        hasInitializedRef.current = false;
        armAssembly = true;
      }
      if (firstPlacement) {
        armAssembly = true;
        if (!userDrivenCameraRef.current) hasInitializedRef.current = false;
      }
      if (dataSourceKey !== null || !hasInitializedRef.current) unnamedConceptsRef.current = false;
      else if (conceptsReplaced) unnamedConceptsRef.current = true;
      const grew = arriving || arrivingRef.current || glidingFromArrival;
      arrivingRef.current = arriving;
      arrivalGlideRef.current = grew;
      if (arriving) arrivalStillRef.current = arrivingDocuments > ARRIVAL_GLIDE_CONCEPT_CEILING;
      const arrivalStill = grew && arrivalStillRef.current;
      if (armAssembly) {
        armTierAssembly(world, firstPlacement ? null : dataSourceKey, arrivalStill || (world.dial != null && placedBefore) || window.matchMedia("(prefers-reduced-motion: reduce)").matches, world.dial?.scene.graph ? FLAT_TIER_TIMING : undefined);
        if (!assembleOnOpen) settleTierAssembly(world);
      } else if (!grew) {
        carryTierAssembly(previousWorld, world);
      }
      if (grew && !armAssembly && previousWorld && hasInitializedRef.current) {
        aimOverview(world, tokens, arrivalStill);
        if (!arrivalStill && !isTierAssembling(world)) travelToPlaces(previousWorld, world, tokens, inFlight);
      } else {
        if (overviewHeld && !armAssembly) {
          if (arrangingAfreshRef.current) aimOverview(world, tokens, false);
          else followOverview(world, tokens);
        }
        if (!grew && !armAssembly && previousWorld && realmDataRef.current === null && !isTierAssembling(world)) travelToPlaces(previousWorld, world, tokens, inFlight, settling.size > 0);
      }
      if (!grew && !armAssembly && previousWorld?.dial?.scene.graph && world.dial?.scene.graph && !view3dRef.current && realmDataRef.current === null) {
        carryDrawnMarks(previousWorld, world);
        // A project's concepts have already faded where they stood (`project-exit.ts`).
        arrivalMotion.arrive(mapChangeOf(previousWorld, world, world.dial.model, (id) => (isLeaving(previousWorld, id) ? null : drawnMarks.get(id) ?? null)), performance.now());
      }
      crowdedSettle.drew([...(world.dial?.scene.graph?.crowded ?? []), ...crowdedOnTheWay], settling, () => ({
        now: performance.now(),
        turnRuns: agentFolderRef.current !== null && readAgentMarks(agentFolderRef.current).runs.some(({ phase }) => phase === "running"),
        held: inHand() || pointerMachineRef.current.phase !== "idle",
        lastTouchedAt: lastInputMsRef.current,
      }), () => setArrangeAttempt((attempt) => attempt + 1));
      arrangingAfreshRef.current = false;
      trySnapInitialCamera(tokens);
      lastActiveMsRef.current = performance.now();
      const namedSince = latest.current.dataSourceKey;
      if (namedSince !== appliedKeyRef.current) latest.current.applySource(namedSince);
      announceWorldSwap(worldRef);
    };
    let cancelSteps = () => {};
    let exitTask: CancelDelay | undefined;
    const built = { nodes, edges };
    const build: RunningBuild = {
      inputs,
      built,
      newest: built,
      running: true,
      cancel: () => {
        build.running = false;
        markWorldBuilding(worldRef, false);
        cancelSteps();
        exitTask?.();
        endProjectExit(worldRef.current);
        releaseWatch.abort();
        simTask?.();
      },
    };
    runningBuildRef.current = build;
    const inHand = () => nodeDragRef.current !== null || pointerMachineRef.current.pressedNodeId !== null;
    const releaseWatch = new AbortController();
    /**
     * Swaps the finished world in, once the person lets go of the node they hold. Until then it waits,
     * still counted as building; a newer graph replaces it, since this effect's cleanup drops it.
     */
    const land = (world: TopologyWorld) => {
      // A seeded picture is drawn only where no map was drawn yet, so the screen is never empty.
      reportFailure(outcome === "seeded" ? { code: SEEDED_CODE, arrangeAgain } : null);
      if (outcome === "seeded" && worldRef.current !== null) {
        markWorldBuilding(worldRef, false);
        build.running = false;
        nameDrawnWorld();
        return;
      }
      if (!inHand()) {
        const drawnWorld = worldRef.current;
        const still = view3dRef.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (still || drawnWorld === null || !startProjectExit(drawnWorld, world)) {
          swapIn(world);
          return;
        }
        // A project taken out of the folder fades where it stands before its world goes.
        lastActiveMsRef.current = performance.now();
        exitTask = holdFor(() => swapOnRelease(world), FLAT_MOTION.exitMs);
        return;
      }
      nameDrawnWorld();
      swapOnRelease(world);
    };
    /** Swaps `world` in now, or as the person lets go of the node they hold. */
    const swapOnRelease = (world: TopologyWorld) => {
      // The release itself: the map's own pointer handling lets go first, as the event reaches the
      // window after the canvas.
      const look = () => {
        if (inHand()) return;
        releaseWatch.abort();
        try {
          swapIn(world);
        } catch (error) {
          fail(error);
        }
      };
      for (const type of ["pointerup", "pointercancel", "lostpointercapture", "keyup"] as const) {
        window.addEventListener(type, look, { signal: releaseWatch.signal });
      }
      look();
    };
    // The previous world stays drawn until this build swaps in; a newer graph cancels it first, but
    // not the layout a save overtook, which the next build waits for (`flat-graph/running-layout.ts`).
    markWorldBuilding(worldRef, true);
    // A layout that gave no picture keeps the last drawn map; only a fault of the build itself reaches the error boundary.
    const fail = (error: unknown) => {
      markWorldBuilding(worldRef, false);
      crowdedSettle.gaveUp(settling);
      build.running = false;
      const code = failureCodeOf(error);
      if (code === OUTDATED_CODE) {
        // No later run of this effect answers for it when it went on with the lists that outdated it.
        if (build.newest !== build.built) setMovedPast((count) => count + 1);
        return;
      }
      if (code !== null && LAYOUT_FAILURE_CODES.has(code)) {
        reportFailure({ code, arrangeAgain });
        nameDrawnWorld();
        return;
      }
      setBuildFailure(() => {
        throw error;
      });
    };
    const dialInput = dialWorldInput(placesOf, dialLabels, graphArea);
    // A part of a folder still being read never pins the next one, so its layout gives way at once.
    if (dialInput && !arriving) {
      dialInput.settling = settling;
      const shown = worldRef.current;
      if (shown?.dial?.scene.graph && !view3dRef.current && realmDataRef.current === null && !isTierAssembling(shown)) dialInput.shownNames = lastDrawnNameBoxes();
      dialInput.runningLayout = runningLayouts.of({ folder: placesOf, area: dialInput.graphAreaPx ?? null, labels: dialLabels, attempt: arrangeAttempt });
    }
    const steps = buildTopologyWorldSteps(live.nodes, live.edges, tokens, dialInput, placeDial, recordingSource, live.mapModelSource, live.radialLayoutSource);
    const openBranch = () => {
      const rootId = openBranchRootRef.current;
      return rootId === null ? null : { rootId, look: { flat: !view3dRef.current, dial: readDialTokens(), map: tokens } };
    };
    cancelSteps = runStepsSliced(withOpenBranch(steps, openBranch, live.radialLayoutSource), land, fail);
    // The next run of this effect cancels it, or lets it go on.
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Only graph and placement inputs and Arrange again rebuild the world; commands and progress have separate effects.
    }, [nodes, edges, dialLabels, arriving, placingTierRead, arrangeAttempt, movedPast]);
    useEffect(() => {
        const dial = worldRef.current?.dial;
        if (!dial || placementStateRef.current === "settled")
            return;
        const shown = dialPlacementOf(dial);
        setDialPlacement(dial, { ...shown, progress: loadProgress });
        // Only the reading line shows the count: a provisional map would repaint unchanged all read long.
        if (dialPlacementLine(shown.state, shown.progress, dialLabels) !== dialPlacementLine(shown.state, loadProgress, dialLabels))
            lastActiveMsRef.current = performance.now();
    }, [loadProgress, worldRef, lastActiveMsRef, dialLabels]);
    useEffect(() => {
        if (!isWorldBuilding(worldRef)) applySource(dataSourceKey);
    }, [applySource, dataSourceKey, worldRef]);
    useEffect(() => {
        const container = containerRef.current;
        if (!container)
            return;
        const settle = () => {
            buildPendingSim();
            if (worldRef.current)
                settleTierAssembly(worldRef.current);
        };
        const events = ["pointerdown", "wheel", "touchstart"] as const;
        for (const type of events)
            container.addEventListener(type, settle, { capture: true, passive: true });
        window.addEventListener("keydown", settle, { capture: true });
        return () => {
            for (const type of events)
                container.removeEventListener(type, settle, { capture: true });
            window.removeEventListener("keydown", settle, { capture: true });
        };
    }, [buildPendingSim, containerRef, worldRef]);
    useEffect(() => {
        const faces = document.fonts;
        if (!faces?.addEventListener) return;
        // A new name can bring characters whose face loads after it was measured.
        const measureAgain = () => {
            if (!namesAwaitFaceRef.current || !worldRef.current) return;
            namesAwaitFaceRef.current = false;
            forgetDrawnNames(worldRef.current);
            lastActiveMsRef.current = performance.now();
        };
        faces.addEventListener("loadingdone", measureAgain);
        return () => faces.removeEventListener("loadingdone", measureAgain);
    }, [lastActiveMsRef, worldRef]);
    return { rescueCameraIfEverythingOffscreen, trySnapInitialCamera };
}
