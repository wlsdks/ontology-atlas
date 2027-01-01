import { useTopologyAppearanceEffects } from "./use-topology-appearance-effects";
import { requestOntologyMapFrame, useTopologyFrameLoop } from "../frame-loop/use-topology-frame-loop";
import { useTopologyObserverBindings } from "./use-topology-observer-bindings";
import { useTopologyOverviewNavigation } from "../camera/use-topology-overview-navigation";
import { useTopologyTrailInputs } from "./use-topology-trail-inputs";

import { useTopologyActivityState } from "./use-topology-activity-state";
import { useTopologyCameraState } from "../camera/use-topology-camera-state";
import { useTopologyDomeState } from "./use-topology-dome-state";
import { useTopologyInteractionState } from "../input/use-topology-interaction-state";
import { useTopologyPresentationState } from "./use-topology-presentation-state";
import { useTopologyRealmState } from "../world/realm/use-topology-realm-state";
import { useTopologySurfaceState } from "./use-topology-surface-state";
import { useTopologyVisibilityState } from "./use-topology-visibility-state";
import { useTopologyWorldState } from "../world/lifecycle/use-topology-world-state";
import { heldMapGraph, holdMapGraph } from "@/shared/lib/open-vault/view-layout/map-graph";
import { useEqualRecordsKept } from "./use-equal-records-kept";

import type { FlatDialFrameProps, UseTopologyLoopArgs } from "./topology-loop-contract";
export type { UseTopologyLoopArgs } from "./topology-loop-contract";

import { useTopologyCameraNavigation } from "../camera/use-topology-camera-navigation";
import { useTopologyCameraPolicy } from "../camera/use-topology-camera-policy";
import { useTopologyClusterExpansion } from "../world/cluster/use-topology-cluster-expansion";
import { useTopologyDomeTransitions } from "./use-topology-dome-transitions";
import { useTopologyFocusNavigation } from "../camera/use-topology-focus-navigation";
import { useTopologyGrowthReplay } from "../world/lifecycle/use-topology-growth-replay";
import { useTopologyInput } from "../input/use-topology-input";
import { useTopologyLayoutCommands } from "../world/lifecycle/use-topology-layout-commands";
import { useTopologyMotionPreference } from "./use-topology-motion-preference";
import { useTopologyRealmTransition } from "../world/realm/use-topology-realm-transition";
import { useTopologyWorldLifecycle } from "../world/lifecycle/use-topology-world-lifecycle";


import {
  useCallback,
  useEffect,
  useMemo, useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject
} from "react";

import {
  DEFAULT_MAP_NAVIGATION_SPEED,
} from "@/shared/lib/preferences/map-navigation-speed-preferences";
import type { SelectionSource } from "../../model/camera/flat-selection-camera";
import { DEFAULT_TIER_REVEAL } from "../../model/visibility/tier-visibility";
import type { TopologyPointerHandlers } from "../input/topology-pointer-types";

import type { MapLayoutMark } from "@/shared/lib/map-canvas/map-layout-morph-store";
import { readOntologyMapMarks } from "../../morph/map-marks";
import { useTopologyMapInstrumentation } from "./use-topology-map-instrumentation";
import type { AgentMotion } from "../../flat-graph/agent/agent-motion";
import { useAgentMotion } from "../../flat-graph/agent/use-agent-motion";
import { useArrivalMotion } from "../../flat-graph/arrival/use-arrival-motion";
import type { LineSight } from "../frame-draw/lens/lines/line-set";
import { useLineDrawing } from "../frame-draw/lens/line-drawing";
import { useLensLines, useLineEndMarks } from "../frame-draw/lens/use-lens-lines";
import { useLensMarks, useVisitsFit } from "../frame-draw/lens/use-lens-marks";
import { useHeldCamera } from "../camera/held-camera";
import { useKeptLeftView } from "../camera/use-kept-left-view";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import { useBorrowedCamera } from "../camera/use-borrowed-camera";
import {
  useTopologyViewportLifecycle
} from "../camera/use-topology-viewport-lifecycle";

const EMPTY_EXPANDED_SET: ReadonlySet<string> = new Set();
const EMPTY_TRAIL: readonly string[] = [];

export type UseTopologyLoopResult = TopologyPointerHandlers & {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  containerRef: RefObject<HTMLDivElement | null>;
  handleKeyDown: (event: ReactKeyboardEvent<HTMLCanvasElement>) => void;
  readLayoutMarks: () => MapLayoutMark[];
  agentMotion: AgentMotion;
  showNode: (slug: string) => void;
};

export function useTopologyLoop(args: UseTopologyLoopArgs): UseTopologyLoopResult {
  const {
    nodes: givenNodes, edges: givenEdges, focusedSlug, emphasizedNeighborSlug = null, dataSourceKey = null, isAside = false, assembleOnOpen = true, arrivingDocuments = 0, overviewFit = "spine",
    fitViewToken, roomFitToken = 0, indexExpanded = false, lensOpen = false, lensAsk = null, lensFit = null, visitsOpen = false, growthReplayToken = 0, onGrowthReplayingChange, spotlightFitToken = 0,
    constellationFocusId = null, selectionReframeToken = 0, relayoutToken, revealToken = 0, onSelectEdge, onHoverEdge, onSelect,
    onPaneClick, onVisibleCountChange, onGraphStatsChange, onDrawnCountChange,
    onZoomTierChange, onContextMenuNode, onContextMenuPane,
    agentFocusNodeId = null, spotlightIds = null, mapLensKind = "recent", pathEdgeIds = null, lensMarks = null, lensSelectedId = null, lensLines = null, chosenLensLine = null, pointedLensLine = null, onLensLinePress, onLensLinePoint, onLensStands,
    selectedEdge = null, previewEdge = null, expandedParents = EMPTY_EXPANDED_SET, onToggleCluster,
    onHoverCluster, realmRootId = null, onEnterRealm, realmEnterButtonRef, realmCaption = null,
    visitedTrail = EMPTY_TRAIL, trailLensActiveRef, clusterBarLabels = null,
    trailHoverNodeIdRef, panelHoverNodeIdRef, tierReveal = DEFAULT_TIER_REVEAL,
    view3d = false, detailPanelVisible = false,
    navigationSpeed = DEFAULT_MAP_NAVIGATION_SPEED, ambientSleepDelayMs,
    onWalkDeadEnd = null, domeEvidence, neuralLabels = null, dialLabels, evidenceStates, impactLens, selectionImpact, onFlatDialChange, agentMarksFolder = null,
    relationCaptions, flatPlacedStore = null, loadProgress = null, placingTierRead = false,
    flatLayoutSource, mapModelSource, radialLayoutSource, onArrangeFailureChange, onCloudFailureChange,
  } = args;
  const nodes = useEqualRecordsKept(givenNodes, dataSourceKey);
  const edges = useEqualRecordsKept(givenEdges, dataSourceKey);
  // The kept list draws the folder at the revision the given one does, and a layout is asked about it.
  const held = nodes === givenNodes ? null : heldMapGraph(givenNodes);
  if (held) holdMapGraph(nodes, held);
  const {
    getRealmCaption, getClusterBarLabels, realmTransitionRef, realmDataRef, realmActiveHandedOffRef,
    wardingFitRef, previousRealmRootIdRef, realmEnterTargetRef, onEnterRealmRef, realmEnterButtonElementRef,
    realmParallaxDepth2Ref, realmParallaxDepth3Ref, previousCameraCenterRef, realmParallaxRef,
    realmTierKindsRef, realmExpandChainRef, clusterBarLabelsRef,
  } = useTopologyRealmState({
    realmCaption,
    clusterBarLabels,
    onEnterRealm,
  });
  const {
    annotationRef, previewEdgePropRef, previewEdgeHeldRef, previewSignatureRef,
    previewAlphaRef, previewCommitRef, previewTransitionRef,
    footprintStepColorRef, footprintTrailLengthRef, footprintAppearAtRef,
    ambientSleepDelayRef, visitedTrailRef, visitedTrailSetRef, drawnTrailLensRef, trailLensPropRef,
    trailBrushPropRef, panelHoverPropRef, agentFocusNodeIdRef, spotlightIdsRef,
    mapLensKindRef, pathEdgeIdsRef, spotlightRampRef, spotlightDashOffsetRef, trailLensRampRef,
    trailLensOpenedAtRef, onZoomTierChangeRef, onDrawnCountChangeRef, drawnNodeCountRef, lastZoomTierRef,
    tierRevealRef,
  } = useTopologyPresentationState({
    relationCaptions,
    previewEdge,
    ambientSleepDelayMs,
    visitedTrail,
    trailLensActiveRef,
    trailHoverNodeIdRef,
    panelHoverNodeIdRef,
    agentFocusNodeId,
    spotlightIds,
    mapLensKind,
    pathEdgeIds,
    onZoomTierChange,
    onDrawnCountChange,
    tierReveal,
  });
  const {
    canvasRef, containerRef, gridCanvasRef, viewportRef, pendingViewportRef, viewportRebuildPendingRef,
    appliedDprScaleRef, viewportSettleFramesRef, commitViewportSizeRef, rebuildViewportLayersRef,
    dustPointsRef, realmStarPointsRef, gridPatternRef,
  } = useTopologySurfaceState();
  const {
    worldRef, simRef, heatRef, nodeDragRef, activeTouchesRef, pinchRef, dragAffectedSetRef, dragStartPosRef,
    dragTugOffsetsRef, dragVelRef, dragPreviousPosRef, dropSeededRef, hoverStartRef, hoverReleasedRef,
    geomPreviousXRef, geomPreviousYRef, sepDisplacedIdsRef, homeSpringsRef, homingActiveRef, homeTargetOverrideRef,
    previousPinnedNodeIdRef,
  } = useTopologyWorldState();
  const {
    view3dRef, pendingFlatCameraRef, neuralRampRef, domeRuntimeRef, domeWorldSourceRef, domeModelBuildRef,
    domeFocusPendingRef, domeFitPendingRef, domeFitDurationRef, flatFitPendingRef,
  } = useTopologyDomeState({
    view3d,
  });
  const heldCamera = useHeldCamera(args.heldCamera ?? null, view3dRef, args.dataSourceKey ?? null, focusedSlug);
  const {
    lastActiveCausesRef, idleDebugEnabledRef, lastFrameTimeRef, navYieldUntilRef, reducedMotionRef,
    selectionPulseRef, hasDependsEdgesRef, hasContainsEdgesRef, lastActiveMsRef, lastInputMsRef,
    previousCameraSampleRef, wakeFrameLoopRef,
  } = useTopologyActivityState();
  /** A selection waiting for the map's next frame; the frame loop asks it each frame until it lands. */
  const pendingFocusRef = useRef<(() => boolean) | null>(null);
  const {
    expandedParentsRef, previousExpandedParentsRef, clusterChipsRef, clusteredIdsRef,
    hoveredClusterIdRef, egoRevealBatchesRef, clusterRevealBatchesRef, batchAppearRef, batchAppearStartRef,
    previousBatchVisibleRef, emphasisRef, egoRevealRef, focusRampRef, chipRevealRef, expandRevealRef, appearRef,
    growthReplayRef, growthReplayAppearRef, growthReplayTokenSeenRef, onGrowthReplayingChangeRef,
    endGrowthReplay, previousNodeIdsRef, bornNodeIdsRef, labelPresentRef, colorFocusRef, rippleStartRef,
  } = useTopologyVisibilityState({
    expandedParents,
    growthReplayToken,
    onGrowthReplayingChange,
  });
  const {
    cameraRef, cameraTargetRef, userDrivenCameraRef, cameraGestureRevisionRef, cameraTweenRef, zoomEaseRef,
    dampingRef, cameraAngularFreqRef, overviewScaleRef, hasInitializedRef, fittedDataSourceKeyRef,
    drawnFarTRef, drawnPanBoundsRef, initialFitTokensRef, lastProcessedSpotlightFitTokenRef, pendingSpotlightFitRef,
    runSpotlightFitRef, reframeViewportRef, viewportCameraTrackedRef, initialRelayoutTokenRef, panelInsetsRef,
    overviewFitRef, selectionCameraRef, talkReachRef,
  } = useTopologyCameraState({
    relayoutToken,
    fitViewToken,
    overviewFit,
  });
  const {
    pointerMachineRef, dragHistoryRef, domeGripRef, camStartAtDownRef, canvasRectRef, focusedSlugRef,
    lastFocusedSlugRef, panelEmphasisNodeIdRef, hoveredNodeIdRef, hoveredEdgeRef, onHoverEdgeRef,
    selectedEdgeRef, drawnHoveredNodeIdRef, focusLeashPxRef, lastTapRef, selectionSourceRef,
  } = useTopologyInteractionState({
    focusedSlug,
    emphasizedNeighborSlug,
    onHoverEdge,
    selectedEdge,
  });
  const onSideInsetsChangeRef = useRef<(() => void) | null>(null);
  const { cameraTokens, domeFitTarget, beginCameraTween } = useTopologyCameraPolicy({
    onSideInsetsChangeRef,
    canvasRef,
    panelInsetsRef,
    reducedMotionRef,
    cameraTweenRef,
    cameraRef,
    view3dRef,
    lastActiveMsRef,
  });
  useTopologyObserverBindings({
        onGrowthReplayingChangeRef,
    onGrowthReplayingChange,
    onZoomTierChangeRef,
    onZoomTierChange,
    onDrawnCountChangeRef,
    onDrawnCountChange,
    onHoverEdgeRef,
    onHoverEdge,
    onEnterRealmRef,
    onEnterRealm,
    realmEnterButtonElementRef,
    realmEnterButtonRef,
    trailLensPropRef,
    trailLensActiveRef,
    trailBrushPropRef,
    trailHoverNodeIdRef,
    panelHoverPropRef,
    panelHoverNodeIdRef,
    focusedSlugRef,
    focusedSlug,
    hoveredNodeIdRef,
    hoveredEdgeRef,
    lastActiveMsRef,
    agentFocusNodeIdRef,
    agentFocusNodeId,
    spotlightIdsRef,
    spotlightIds,
    mapLensKindRef,
    mapLensKind,
    pathEdgeIdsRef,
    pathEdgeIds,
  });
  useTopologyDomeTransitions({
    lastActiveMsRef,
    view3dRef,
    view3d,
    domeFitPendingRef,
    domeFitDurationRef,
    flatFitPendingRef,
    domeRuntimeRef,
    lastInputMsRef,
    detailPanelVisible,
    realmTransitionRef,
    focusedSlugRef,
  });
  useTopologyAppearanceEffects({
    footprintStepColorRef,
    canvasRef,
    navYieldUntilRef,
    hoveredNodeIdRef,
    lastActiveMsRef,
    ambientSleepDelayRef,
    ambientSleepDelayMs,
    tierRevealRef,
    tierReveal,
    selectedEdgeRef,
    selectedEdge,
    annotationRef,
    relationCaptions,
  });
  const domeEvidenceRef = useRef<ReadonlyMap<string, "current" | "stale" | "unknown"> | null>(domeEvidence ?? null);
  const neuralLabelsRef = useRef(neuralLabels);
  useEffect(() => {
    neuralLabelsRef.current = neuralLabels;
    lastActiveMsRef.current = performance.now();
  }, [neuralLabels, lastActiveMsRef]);
  useEffect(() => {
    domeEvidenceRef.current = domeEvidence ?? null;
    lastActiveMsRef.current = performance.now();
  }, [domeEvidence, lastActiveMsRef]);
  const flatDialRef = useRef<FlatDialFrameProps>({ labels: null, evidence: null, impactLens: false, selectionImpact: null, lens: null, agent: null, arrival: null, onChange: undefined, sent: null });
  const agentMotion = useAgentMotion(agentMarksFolder, requestOntologyMapFrame);
  const arrivalMotion = useArrivalMotion(dataSourceKey, requestOntologyMapFrame);
  useEffect(() => {
    flatDialRef.current.agent = agentMotion;
    flatDialRef.current.arrival = arrivalMotion;
  }, [agentMotion, arrivalMotion]);
  const lensFitIdsRef = useRef<ReadonlySet<string> | null>(null);
  const lensLitIdsRef = useRef<ReadonlySet<string> | null>(null);
  const lineSightRef = useRef<LineSight>({ wanted: null });
  useEffect(() => {
    const dial = flatDialRef.current;
    dial.labels = dialLabels ?? null;
    dial.evidence = evidenceStates ?? null;
    dial.impactLens = impactLens ?? false;
    dial.selectionImpact = selectionImpact ?? null;
    dial.onChange = onFlatDialChange;
    lastActiveMsRef.current = performance.now();
  }, [dialLabels, evidenceStates, impactLens, selectionImpact, onFlatDialChange, lastActiveMsRef]);
  useTopologyClusterExpansion({
    previousExpandedParentsRef,
    expandedParents,
    expandedParentsRef,
    lastActiveMsRef,
    worldRef,
    viewportRef,
    hasInitializedRef,
    overviewScaleRef,
    cameraTokens,
    dampingRef,
    cameraTargetRef,
    userDrivenCameraRef,
    cameraAngularFreqRef,
    beginCameraTween,
    domeRuntimeRef,
    mapLensKindRef,
    recentLensIds: mapLensKind === "recent" ? spotlightIds : null,
  });
  useTopologyTrailInputs({
    panelEmphasisNodeIdRef,
    emphasizedNeighborSlug,
    visitedTrailRef,
    visitedTrail,
    visitedTrailSetRef,
    lastActiveMsRef,
  });
  useTopologyMotionPreference({
    reducedMotionRef,
  });
    const { rescueCameraIfEverythingOffscreen, trySnapInitialCamera } = useTopologyWorldLifecycle({
        worldRef,
        viewportRef,
        cameraRef,
    overviewFitRef,
    focusedSlugRef,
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
    isAside,
    dataSourceKey,
    relayoutToken,
    assembleOnOpen,
    arrivingDocuments,
    fittedDataSourceKeyRef,
    pendingFlatCameraRef,
    dialLabels: dialLabels ?? null,
    flatPlacedStore,
    loadProgress,
    placingTierRead,
    openBranchRootRef: previousRealmRootIdRef,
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
  });

  useTopologyViewportLifecycle({
    elements: {
      canvasRef,
      containerRef,
      canvasRectRef,
    },
    viewport: {
      viewportRef,
      pendingViewportRef,
      viewportRebuildPendingRef,
      viewportCameraTrackedRef,
      hasInitializedRef,
    },
    layers: {
      gridCanvasRef,
      gridPatternRef,
      dustPointsRef,
            realmStarPointsRef,
    },
    frameBridge: {
      commitViewportSizeRef,
      rebuildViewportLayersRef,
      reframeViewportRef,
      wakeFrameLoopRef,
    },
    trySnapInitialCamera,
    rescueCameraIfEverythingOffscreen,
  });
  const { runOverviewFit } = useTopologyOverviewNavigation({
    worldRef,
    viewportRef,
    hasInitializedRef,
    realmDataRef,
    realmTransitionRef,
    expandedParentsRef,
    cameraTargetRef,
    userDrivenCameraRef,
    dampingRef,
    cameraAngularFreqRef,
    beginCameraTween,
    domeRuntimeRef,
    domeFitTarget,
    lastActiveMsRef,
    overviewFitRef,
    spotlightIdsRef,
    mapLensKindRef,
    runSpotlightFitRef,
    clusteredIdsRef,
    cameraTokens,
    overviewScaleRef,
    heldCamera,
  });
  useTopologyGrowthReplay({
    dataSourceKey,
    growthReplayToken,
    growthReplayTokenSeenRef,
    growthReplayRef,
    endGrowthReplay,
    worldRef,
    reducedMotionRef,
    runOverviewFit,
    cameraTargetRef,
    overviewScaleRef,
    domeRuntimeRef,
    clusteredIdsRef,
    tierRevealRef,
    growthReplayAppearRef,
    appearRef,
    lastActiveMsRef,
    onGrowthReplayingChangeRef,
    canvasRef,
  });
  const pathKey = useMemo(() => (mapLensKind === "path" && spotlightIds?.size ? [...spotlightIds].join("\n") : null), [mapLensKind, spotlightIds]);
  const { letGo: letBorrowedPlaceGo } = useBorrowedCamera({
    mapLensKind,
    constellationFocusId,
    lensOpen,
    visitsOpen,
    focusedSlug,
    inspecting: `${detailPanelVisible} ${selectedEdge ? `${selectedEdge.sourceId} ${selectedEdge.targetId}` : ""}`,
    onSideInsetsChangeRef,
    dataSourceKey,
    relayoutToken,
    fitViewToken,
    roomFitToken,
    indexExpanded,
    initialFitTokensRef,
    runOverviewFit,
    runSpotlightFitRef,
    beginCameraTween,
    cameraTokens,
    cameraRef,
    cameraTargetRef,
    reducedMotionRef,
    userDrivenCameraRef,
    cameraGestureRevisionRef,
    dampingRef,
    cameraAngularFreqRef,
    lastActiveMsRef,
    focusLeashPxRef,
    selectionCameraRef,
    domeRuntimeRef,
    realmTransitionRef,
    worldRef,
    viewportRef,
    overviewFitRef,
    expandedParentsRef,
    clusteredIdsRef,
  });
  const drawing = useLineDrawing(lensLines !== null);
  const marksDrawn = useLineEndMarks(drawing, lensLines, lensMarks);
  const drawsLines = drawing !== null && lensLines !== null;
  const wholeMap = useMemo(() => (drawsLines ? () => new Set(worldRef.current?.nodes.map(({ id }) => id)) : null), [drawsLines, worldRef]);
  useLensMarks({ lensAsk, lensFit, wholeMap, lineSightRef, lensMarks: marksDrawn, lensSelectedId, flatDialRef, lensFitIdsRef, lensLitIdsRef, lastActiveMsRef, reducedMotionRef, runSpotlightFitRef, pendingSpotlightFitRef, userDrivenCameraRef, cameraGestureRevisionRef });
  useLensLines({ drawing, lensLines, chosenLensLine, pointedLensLine, onLensStands, lineSightRef, flatDialRef, lastActiveMsRef });
  useVisitsFit({ visitsOpen, visitedTrail, lensFitIdsRef, runSpotlightFitRef, pendingSpotlightFitRef });
  useTopologyCameraNavigation({
    isAside,
    lensFitIdsRef,
    lensLitIdsRef,
    visitsOpen,
    worldRef,
    viewportRef,
    canvasRef,
    hasInitializedRef,
    realmDataRef,
    realmTransitionRef,
    expandedParentsRef,
    cameraTargetRef,
    userDrivenCameraRef,
    dampingRef,
    cameraAngularFreqRef,
    beginCameraTween,
    domeRuntimeRef,
    domeFitTarget,
    lastActiveMsRef,
    overviewFitRef,
    spotlightIdsRef,
    runSpotlightFitRef,
        clusteredIdsRef,
    cameraTokens,
    overviewScaleRef,
    mapLensKindRef,
    pathKey,
    constellationFocusId,
    cameraTweenRef,
    cameraRef,
    spotlightFitToken,
    lastProcessedSpotlightFitTokenRef,
    pendingSpotlightFitRef,
    focusedSlugRef,
    selectedEdgeRef,
    domeFocusPendingRef,
    reframeViewportRef,
    selectionCameraRef,
    talkReachRef,
    cameraGestureRevisionRef,
    focusLeashPxRef,
    heldCamera,
  });
  useTopologyLayoutCommands({
    relayoutToken,
    initialRelayoutTokenRef,
    worldRef,
    nodeDragRef,
    heatRef,
    dragAffectedSetRef,
    dragStartPosRef,
    dragTugOffsetsRef,
    realmDataRef,
    realmTransitionRef,
    simRef,
    homeSpringsRef,
    homeTargetOverrideRef,
    homingActiveRef,
        revealToken,
    });
    const selectFromMap = useCallback((slug: string, source: SelectionSource) => {
      selectionSourceRef.current = { slug, source, from: { ...cameraTargetRef.current } };
      onSelect?.(slug, source);
    }, [cameraTargetRef, onSelect, selectionSourceRef]);
    const { flyToNode, showNode } = useTopologyFocusNavigation({
    panelInsetsRef,
    pendingFocusRef,
        lastFocusedSlugRef,
        isAside,
        focusedSlug,
        egoRevealBatchesRef,
        selectionPulseRef,
        cameraTargetRef,
    cameraRef,
    constellationFocusId,
    cameraGestureRevisionRef,
    userDrivenCameraRef,
    dampingRef,
    cameraAngularFreqRef,
    lastActiveMsRef,
    beginCameraTween,
    focusedSlugRef,
    canvasRef,
    worldRef,
    viewportRef,
    overviewScaleRef,
    view3dRef,
    realmTransitionRef,
    domeRuntimeRef,
    realmDataRef,
    expandedParentsRef,
    cameraTokens,
    focusLeashPxRef,
    overviewFitRef,
    clusteredIdsRef,
    mapLensKindRef,
    spotlightIdsRef,
    selectionCameraRef,
    selectionSourceRef,
    selectionReframeToken,
    heldCamera,
  });
  useTopologyRealmTransition({
    view3d, cameraTokens, dialLabels, radialLayoutSource, realmRootId,
    previousRealmRootIdRef,
    lastActiveMsRef,
    worldRef,
    viewportRef,
    reducedMotionRef,
    nodeDragRef,
    heatRef,
    dragAffectedSetRef,
    dragStartPosRef,
    dragTugOffsetsRef,
    realmActiveHandedOffRef,
    expandedParentsRef,
    realmDataRef,
    wardingFitRef,
    realmTransitionRef,
    homingActiveRef,
    homeSpringsRef,
    homeTargetOverrideRef,
    hasInitializedRef,
    cameraRef,
    dampingRef,
    cameraTargetRef,
    userDrivenCameraRef,
    cameraAngularFreqRef,
    beginCameraTween,
    simRef,
    overviewFitRef,
    clusteredIdsRef,
    overviewScaleRef,
  });

  useTopologyFrameLoop({
    canvasRef,
    projection: { domeRuntimeRef, cameraRef, reducedMotionRef, neuralRampRef },
    recovery: { lastActiveMsRef, viewportRebuildPendingRef, wakeFrameLoopRef, pendingFocusRef },
    domeFrameStage: {
      view3dRef,
      realmTransitionRef,
      domeRuntimeRef,
      domeWorldSourceRef,
      domeModelBuildRef,
      domeFitPendingRef,
      domeFitDurationRef,
      flatFitPendingRef,
      domeFocusPendingRef,
      cameraRef,
      cameraTargetRef,
      dampingRef,
      cameraAngularFreqRef,
      userDrivenCameraRef,
      overviewScaleRef,
      overviewFitRef,
      expandedParentsRef,
      clusteredIdsRef,
      pointerMachineRef,
      reducedMotionRef,
      lastActiveMsRef,
      viewportRef,
      beginCameraTween,
      cameraTokens,
      domeFitTarget,
      onCloudFailureChange,
      heldCamera,
    },
    worldMotionFrameStage: {
      simRef,
      nodeDragRef,
      heatRef,
      homingActiveRef,
      dragAffectedSetRef,
      dragStartPosRef,
      dragTugOffsetsRef,
      dragVelRef,
      dragPreviousPosRef,
      dropSeededRef,
      geomPreviousXRef,
      geomPreviousYRef,
      sepDisplacedIdsRef,
      homeSpringsRef,
      homeTargetOverrideRef,
      previousPinnedNodeIdRef,
      clusteredIdsRef,
      expandedParentsRef,
      view3dRef,
      domeRuntimeRef,
      realmDataRef,
      realmTransitionRef,
      realmActiveHandedOffRef,
      wardingFitRef,
      reducedMotionRef,
      pendingFlatCameraRef,
      cameraGestureRevisionRef,
      cameraRef,
      cameraTargetRef,
      cameraTweenRef,
      cameraAngularFreqRef,
      dampingRef,
      userDrivenCameraRef,
      overviewScaleRef,
      overviewFitRef,
      beginCameraTween,
    },
    cameraFrameStage: {
      focusedSlugRef,
      trailLensPropRef,
      trailBrushPropRef,
      panelHoverPropRef,
      hoveredNodeIdRef,
      drawnHoveredNodeIdRef,
      panelEmphasisNodeIdRef,
      cameraTweenRef,
      zoomEaseRef,
      reducedMotionRef,
      cameraRef,
      cameraTargetRef,
      dampingRef,
      overviewScaleRef,
      cameraAngularFreqRef,
      lastInputMsRef,
      ambientSleepDelayRef,
      selectedEdgeRef,
      pointerMachineRef,
      domeRuntimeRef,
      focusLeashPxRef,
      panelInsetsRef,
      userDrivenCameraRef,
      clusteredIdsRef,
      emphasisRef,
      rippleStartRef,
      egoRevealRef,
      focusRampRef,
      growthReplayRef,
      growthReplayAppearRef,
      appearRef,
      tierRevealRef,
      drawnFarTRef,
      drawnPanBoundsRef,
      colorFocusRef,
      realmDataRef,
      realmTransitionRef,
      realmParallaxDepth2Ref,
      realmParallaxDepth3Ref,
      realmParallaxRef,
      previousCameraCenterRef,
      lastZoomTierRef,
      onZoomTierChangeRef,
    },
    clusterFrameStage: {
      expandedParentsRef,
      overviewFitRef,
      realmExpandChainRef,
      realmDataRef,
      focusedSlugRef,
      egoRevealBatchesRef,
      clusterRevealBatchesRef,
      previousBatchVisibleRef,
      batchAppearRef,
      batchAppearStartRef,
    },
    realmFrameStage: {
      realmTransitionRef,
      realmDataRef,
      reducedMotionRef,
      realmParallaxRef,
      wardingFitRef,
      realmEnterButtonElementRef,
      focusedSlugRef,
      onEnterRealmRef,
      realmEnterTargetRef,
      domeRuntimeRef,
      getRealmCaption,
    },
    revealFrameStage: {
      chipRevealRef,
      batchAppearRef,
      batchAppearStartRef,
      expandRevealRef,
      reducedMotionRef,
    },
    frameGate: {
      flatDialRef,
      pointerMachineRef,
      nodeDragRef,
      pendingViewportRef,
      appliedDprScaleRef,
      viewportRef,
      commitViewportSizeRef,
      viewportSettleFramesRef,
      lastActiveMsRef,
      viewportRebuildPendingRef,
      rebuildViewportLayersRef,
      worldRef,
      lastFrameTimeRef,
      previewEdgePropRef,
      previewSignatureRef,
      previewEdgeHeldRef,
      previewTransitionRef,
      previewAlphaRef,
      previewCommitRef,
      reducedMotionRef,
      navYieldUntilRef,
      cameraRef,
      cameraTargetRef,
      previousCameraSampleRef,
      lastInputMsRef,
      ambientSleepDelayRef,
      domeRuntimeRef,
      view3dRef,
      realmTransitionRef,
      domeFocusPendingRef,
      growthReplayRef,
      growthReplayAppearRef,
      endGrowthReplay,
      heatRef,
      homingActiveRef,
      selectionPulseRef,
      hasDependsEdgesRef,
      focusedSlugRef,
      hasContainsEdgesRef,
      hoveredNodeIdRef,
      panelEmphasisNodeIdRef,
      hoveredClusterIdRef,
      trailLensPropRef,
      trailBrushPropRef,
      panelHoverPropRef,
            neuralRampRef,
      drawnTrailLensRef,
      trailLensRampRef,
      visitedTrailRef,
      colorFocusRef,
      selectedEdgeRef,
      spotlightRampRef,
      spotlightIdsRef,
      idleDebugEnabledRef,
      lastActiveCausesRef,
    },
    presentationFrameStage: {
            domeRuntimeRef,
      clusterChipsRef,
      clusteredIdsRef,
      realmTierKindsRef,
      visitedTrailRef,
      footprintTrailLengthRef,
      footprintAppearAtRef,
      reducedMotionRef,
      spotlightRampRef,
      spotlightIdsRef,
      spotlightDashOffsetRef,
      trailLensOpenedAtRef,
      trailLensRampRef,
      view3dRef,
      neuralRampRef,
      panelInsetsRef,
      gridPatternRef,
      dustPointsRef,
      hoverStartRef,
      hoverReleasedRef,
      hoveredEdgeRef,
      selectedEdgeRef,
      annotationRef,
      previewEdgeHeldRef,
      previewAlphaRef,
      previewCommitRef,
      emphasisRef,
      egoRevealRef,
      focusRampRef,
      growthReplayRef,
      growthReplayAppearRef,
      appearRef,
      bornNodeIdsRef,
      chipRevealRef,
      expandRevealRef,
      batchAppearRef,
      labelPresentRef,
      colorFocusRef,
      selectionPulseRef,
      agentFocusNodeIdRef,
      hoveredClusterIdRef,
            realmStarPointsRef,
      footprintStepColorRef,
      visitedTrailSetRef,
      mapLensKindRef,
      pathEdgeIdsRef,
      tierRevealRef,
      getClusterBarLabels,
      drawnTrailLensRef,
      drawnNodeCountRef,
      onDrawnCountChangeRef,
      domeEvidenceRef,
      neuralLabelsRef,
      flatDialRef,
    },
  });
  useKeptLeftView({
    dataSourceKey: args.dataSourceKey ?? null, view3dRef, focusedSlugRef, viewportRef, worldRef, cameraTargetRef, overviewScaleRef, userDrivenCameraRef,
    selectionCameraRef, cameraGestureRevisionRef, focusLeashPxRef, domeRuntimeRef, hasInitializedRef, realmDataRef, talkReachRef,
  });
  const onFreeCameraMoveRef = useLatestRef(args.onFreeCameraMove);
  const { handlersRef, handlers, wrappedHandlers } = useTopologyInput({
    heldCamera,
    onFreeCameraMoveRef,
    navigationSpeed,
    worldRef,
    cameraRef,
    cameraTargetRef,
    cameraTweenRef,
    zoomEaseRef,
    dampingRef,
    cameraAngularFreqRef,
    viewportRef,
    pointerMachineRef,
    dragHistoryRef,
    domeGripRef,
    camStartAtDownRef,
    canvasRectRef,
    canvasRef,
    focusedSlugRef,
    hoveredNodeIdRef,
    rippleStartRef,
    reducedMotionRef,
    userDrivenCameraRef,
    cameraGestureRevisionRef,
    simRef,
    heatRef,
    nodeDragRef,
    dragAffectedSetRef,
    dragStartPosRef,
    overviewScaleRef,
    activeTouchesRef,
    pinchRef,
    hoveredEdgeRef,
    selectedEdgeRef,
    clusterChipsRef,
    lastTapRef,
    clusterBarLabelsRef,
    clusteredIdsRef,
    hoveredClusterIdRef,
    realmParallaxRef,
    realmTierKindsRef,
    domeRuntimeRef,
    neuralRampRef,
    tierRevealRef,
        pathEdgeIdsRef,
    visitedTrailRef,
    onSelect: selectFromMap,
    onSelectEdge,
    onLensLinePress,
    onLensLinePoint,
    onHoverEdge,
    onPaneClick,
    onContextMenuNode,
    onContextMenuPane,
    onToggleCluster,
    onHoverCluster,
    egoRevealBatchesRef,
    clusterRevealBatchesRef,
    realmEnterButtonRef,
    realmEnterTargetRef,
    onEnterRealmRef,
    lastInputMsRef,
    lastActiveMsRef,
    onWalkDeadEnd,
    runOverviewFit,
    letBorrowedPlaceGo,
    beginCameraTween,
    flyToNode,
  });
  useTopologyMapInstrumentation({
    scene: {
      canvasRef,
      viewportRef,
      worldRef,
      simRef,
      clusteredIdsRef,
      clusterChipsRef,
      previewEdgeHeldRef,
      domeRuntimeRef,
      domeModelBuildRef,
      neuralRampRef,
      reducedMotionRef,
      appearRef,
    },
    interaction: {
      handlersRef,
      pointerMachineRef,
      nodeDragRef,
      cameraRef,
      cameraTargetRef,
      hoveredNodeIdRef,
      drawnHoveredNodeIdRef,
      focusedSlugRef,
      selectedEdgeRef,
      agentFocusNodeIdRef,
    },
    activity: {
      idleDebugEnabledRef,
      lastActiveCausesRef,
      heatRef,
      lastInputMsRef,
      lastActiveMsRef,
      homeSpringsRef,
    },
    lens: {
      mapLensKindRef,
      spotlightIdsRef,
      pathEdgeIdsRef,
      visitedTrailRef,
      trailLensRampRef,
      drawnFarTRef,
      drawnPanBoundsRef,
    },
  });

  const readLayoutMarks = useCallback(
    () => readOntologyMapMarks({ worldRef, cameraRef, viewportRef, domeRuntimeRef }), [cameraRef, domeRuntimeRef, viewportRef, worldRef]);

  return { canvasRef, containerRef, readLayoutMarks, agentMotion, showNode, ...handlers, ...wrappedHandlers };
}
