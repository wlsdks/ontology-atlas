import type { DomainCensusRow } from "@/entities/knowledge-graph";
import type { useTopologyAuthoring } from "../../model/authoring/use-topology-authoring";
import type { useTopologyCanvasFocus } from "../../model/use-topology-canvas-focus";
import type { useTopologyCreateIntent } from "../../model/authoring/use-topology-create-intent";
import type { useTopologyExplorationLenses } from "../../model/map-canvas/use-topology-exploration-lenses";
import type { useTopologyGraphProjection } from "../../model/map-canvas/use-topology-graph-projection";
import type { useTopologyIndexPresentation } from "../../model/index-panel/use-topology-index-presentation";
import type { useTopologyInspectorState } from "../../model/inspector/use-topology-inspector-state";
import type { useTopologyNavigationActions } from "../../model/use-topology-navigation-actions";
import type { useTopologyPreferences } from "../../model/use-topology-preferences";
import type { useTopologyRouteControls } from "../../model/route-state/use-topology-route-controls";
import type { useTopologySceneControls } from "../../model/map-canvas/use-topology-scene-controls";
import type { useTopologyVaultReadModel } from "../../model/use-topology-vault-read-model";

import type { MapLayoutView } from "@/shared/lib/map-canvas/map-layout-morph-store";
import { useAgentTagWords } from "../../model/agent/agent-marks/agent-work-words";
import { cancelMapNavigation, completeMapNavigation } from "@/shared/lib/navigation/map-navigation-pending";
import { takesNoFallenPress } from "@/shared/lib/overlays/second-press";
import { WidgetErrorFallback } from "@/shared/ui";
import { ErrorBoundary } from "@/shared/ui/fallbacks/error-boundary";
import { SilentSuspense } from "@/shared/ui/fallbacks/silent-suspense";
import {
  MapLayoutMorphOverlay,
  OntologyMap,
  PLAIN_TIER_REVEAL,
  capabilityTierRead,
  conceptDegrees,
  containmentParents,
  mapLabelText,
  predictMapLayoutTarget,
  useBodyLabelFont,
  type FlatDialState,
} from "@/widgets/ontology-map";
import { lazy, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useVaultLoadProgress } from "@/entities/vault-session";
import { useFlatPlacedStore } from "../../model/map-canvas/use-flat-placed-store";
import { readHexRelief } from "@/shared/lib/preferences/map-view-preferences";
import { readHexPlacement } from "../../model/map-canvas/hex-board-placement-store";
import { dueOf, useMapEvidenceStates, useToReviewCounts } from "@/features/vault-ontology";
import { useMapLayoutMorph } from "../../model/map-canvas/use-map-layout-morph";
import { TopologyNeuralLegend, useNeuralLabels } from "../map-readouts/TopologyNeuralLegend";
import { useSelectionImpact } from "../../model/map-canvas/use-selection-impact";
import { useLastPlaceCameras } from "../../model/route-state/use-last-place";
import { TopologyFlatKey } from "../map-readouts/TopologyScopeReadout";
import { markedEvidence } from "../map-readouts/marked-evidence";
import type { WorkaroundLensMark } from "../../lib/workarounds/lens-marks";
import type { OutsideOnMap } from "../../model/outside/use-outside-lens";

const TopologyHexBoardSurface = lazy(() => import("./TopologyHexBoardSurface").then((module) => ({ default: module.TopologyHexBoardSurface })));

export interface TopologyMapRendererProps {
  localGraphRoot: string | null;
  mapEntryTicket: number | null;
  expandAllActive: boolean;
  mapAssemblesOnOpen: boolean;
  combinedFitToken: number;
  /** Raised when the concept list opens or folds beside the map. */
  roomFitToken?: number;
  setGrowthReplaying: React.Dispatch<React.SetStateAction<boolean>>;
  topologyRelayoutToken: number;
  setTopologyVisibleCount: React.Dispatch<React.SetStateAction<number | null>>;
  footprintVisitedIds: string[];
  footprintLensActiveRef: React.RefObject<boolean>;
  footprintBrushNodeIdRef: React.RefObject<string | null>;
  ontologySearchOpen: boolean;
  topologyInspectorState: Pick<ReturnType<typeof useTopologyInspectorState>, "nodePanelMounted">;
  topologyRouteControls: Pick<ReturnType<typeof useTopologyRouteControls>, "expandedParentSet" | "handleToggleCluster" | "handleEnterRealm">;
  topologyNavigationActions: Pick<ReturnType<typeof useTopologyNavigationActions>, "handleClose" | "handleSelect">;
  mapRelationCaptions: ReadonlyMap<string, string> | null;
  topologyGraphProjection: Pick<ReturnType<typeof useTopologyGraphProjection>, "ontologyMapGraph" | "mapModel" | "canvasSelectedSlug" | "resolvedRealmSlug">;
  topologyPreferences: Pick<
    ReturnType<typeof useTopologyPreferences>,
    | "t"
    | "tTopologyKeyboardWalk"
    | "hexBoard"
    | "reducedMotion"
    | "audiencePlain"
    | "neural"
    | "navigationSpeed"
  >;
  topologyVaultReadModel: Pick<
    ReturnType<typeof useTopologyVaultReadModel>,
    "deeplinkSourceReady" | "vaultIdentity" | "spotlightFitToken" | "selectedOntologyNode" | "ontologyInsight" | "vault" | "placeRoot" | "gitVaultPath"
  >;
  topologyAuthoring: Pick<
    ReturnType<typeof useTopologyAuthoring>,
    | "canCreateNode"
    | "setHoverEdge"
    | "setSelectedEdge"
    | "handleHoverEdge"
    | "selectedEdge"
    | "mapRelationPreview"
    | "setMeaningEditorState"
    | "agentFocusNodeId"
    | "handleHoverCluster"
  >;
  topologySceneControls: Pick<
    ReturnType<typeof useTopologySceneControls>,
    | "handleExpandRequest"
    | "handleMapFrameDrawn"
    | "handleTopologyGraphStatsChange"
    | "mapLensIds"
    | "mapLensKind"
    | "pathLensEdgeIds"
    | "pathExpandedParents"
    | "allExpandedParentIds"
    | "realmCaption"
    | "clusterBarLabels"
    | "dialLabels"
  >;
  topologyCanvasFocus: Pick<ReturnType<typeof useTopologyCanvasFocus>, "setFullDetailSlug" | "handleContextMenuNode" | "panelHoverNodeIdRef" | "holdMapPointedAt">;
  topologyExplorationLenses: Pick<ReturnType<typeof useTopologyExplorationLenses>, "constellationFitToken" | "routedConstellation" | "spotlightExpandedParents">;
  topologyIndexPresentation: Pick<ReturnType<typeof useTopologyIndexPresentation>, "renderedIndexState">;
  topologyCreateIntent: Pick<ReturnType<typeof useTopologyCreateIntent>, "openCreateNode">;
  impactLensActive: boolean;
  /** Bumped when the code reader settles in its seat, so the selection slides clear of it. */
  selectionReframeToken: number;
  /** Where the flat map's key draws: the legend surface at the map's bottom-left inset. */
  flatKeySlot?: HTMLElement | null;
  /** The workarounds lens's counts on the flat map; null draws the map as it is. */
  lensMarks?: WorkaroundLensMark[] | null;
  lensOpen?: boolean;
  /** What the open lens was asked to show; a new value frames it once. */
  lensAsk?: string | null;
  visitsOpen?: boolean;
  /** What each project and domain holds, as the concept list counts it. */
  census: ReadonlyMap<string, DomainCensusRow> | null;
  /** A form or a permission card owns the keyboard, so the map's keys wait. */
  keysBlocked: boolean;
  /** The lens's selected concept, ringed on the map. */
  lensSelectedId?: string | null;
  /** The lines between concepts the lens of scopes draws on the flat map, and what it hears of them. */
  outsideOnMap?: OutsideOnMap | null;
}

export function TopologyMapRenderer({
  localGraphRoot, mapEntryTicket, expandAllActive, mapAssemblesOnOpen, combinedFitToken, roomFitToken = 0, setGrowthReplaying,
  topologyRelayoutToken, setTopologyVisibleCount, footprintVisitedIds, footprintLensActiveRef,
  footprintBrushNodeIdRef, ontologySearchOpen, topologyInspectorState, topologyRouteControls,
  topologyNavigationActions, mapRelationCaptions, topologyGraphProjection, topologyPreferences,
  topologyVaultReadModel, topologyAuthoring, topologySceneControls, topologyCanvasFocus, topologyExplorationLenses,
  topologyIndexPresentation, topologyCreateIntent, impactLensActive, selectionReframeToken, flatKeySlot = null,
  lensMarks = null, lensOpen = false, lensAsk = null, visitsOpen = false, census, keysBlocked,
  lensSelectedId = null, outsideOnMap = null,
}: TopologyMapRendererProps) {
  const { t, tTopologyKeyboardWalk, hexBoard, reducedMotion, audiencePlain, neural, navigationSpeed } = topologyPreferences;
  const { ontologyMapGraph, mapModel, canvasSelectedSlug, resolvedRealmSlug } = topologyGraphProjection;
  const { deeplinkSourceReady, vaultIdentity, spotlightFitToken, selectedOntologyNode, ontologyInsight, vault, placeRoot, gitVaultPath } = topologyVaultReadModel;
  const agentTagWords = useAgentTagWords();
  const arrivingDocuments = vault.partialTotal;
  const arriving = arrivingDocuments > 0;
  const dataSourceKey = deeplinkSourceReady || arriving ? vaultIdentity : null;
  const loadProgress = useVaultLoadProgress();
  const placingTierRead = useMemo(
    () => arriving && capabilityTierRead((ontologyInsight?.nodes ?? []).flatMap((node) => node.evidenceIds)),
    [arriving, ontologyInsight],
  );
  const {
    canCreateNode, setHoverEdge, setSelectedEdge, handleHoverEdge, selectedEdge,
    mapRelationPreview, setMeaningEditorState, agentFocusNodeId, handleHoverCluster,
  } = topologyAuthoring;
  const {
    handleExpandRequest, handleMapFrameDrawn, handleTopologyGraphStatsChange, mapLensIds, mapLensKind,
    pathLensEdgeIds, pathExpandedParents, allExpandedParentIds, realmCaption, clusterBarLabels, dialLabels,
  } = topologySceneControls;
  const { setFullDetailSlug, handleContextMenuNode, panelHoverNodeIdRef, holdMapPointedAt } = topologyCanvasFocus;
  /** The far end of a line pressed from the chosen concept: the map keeps that concept and lights this end. */
  const relationEndRead = selectedEdge?.openedFromId === undefined ? null
    : selectedEdge.sourceId === selectedEdge.openedFromId ? selectedEdge.targetId : selectedEdge.sourceId;
  useEffect(() => {
    if (relationEndRead === null) return undefined;
    holdMapPointedAt(relationEndRead);
    return () => holdMapPointedAt(null);
  }, [holdMapPointedAt, relationEndRead]);
  const pointedLensLine = usePointedInList(outsideOnMap);
  const { constellationFitToken, routedConstellation, spotlightExpandedParents } = topologyExplorationLenses;
  const { renderedIndexState } = topologyIndexPresentation;
  const { openCreateNode } = topologyCreateIntent;
  const { handleClose, handleSelect } = topologyNavigationActions;
  const { expandedParentSet, handleToggleCluster, handleEnterRealm } = topologyRouteControls;
  const { nodePanelMounted } = topologyInspectorState;
  const mapEvidence = useMapEvidenceStates({ nodes: ontologyInsight?.nodes, enabled: !hexBoard });
  const toReview = dueOf(useToReviewCounts(ontologyInsight?.nodes, mapEvidence));
  const markedStates = useMemo(() => markedEvidence(mapEvidence, toReview, ontologyMapGraph.nodes.map((node) => node.id)), [mapEvidence, toReview, ontologyMapGraph.nodes]);
  const dialEvidence = mapEvidence.availability === "reading" ? null : markedStates;
  const evidenceStates = mapEvidence.availability === "measured" || markedStates !== mapEvidence.states ? dialEvidence : null;
  const neuralLabels = useNeuralLabels();
  const labelText = useMemo(() => mapLabelText(ontologyMapGraph.nodes, dialLabels), [ontologyMapGraph.nodes, dialLabels]);
  const labelFont = useBodyLabelFont(labelText);
  const dialLabelsInFont = useMemo(() => (labelFont.adopted && dialLabels ? { ...dialLabels } : dialLabels), [dialLabels, labelFont.adopted]);
  const [flatLineKinds, setFlatLineKinds] = useState<number | null>(null);
  const [flatLinks, setFlatLinks] = useState<{ shown: number; total: number } | null>(null);
  const handleFlatDialChange = useCallback((state: FlatDialState) => {
    const summary = state.summary;
    setFlatLineKinds(summary?.lineKinds ?? null);
    setFlatLinks((was) => {
      if (!summary) return null;
      return was?.shown === summary.linksShown && was.total === summary.linksTotal ? was : { shown: summary.linksShown, total: summary.linksTotal };
    });
  }, []);
  const [hexFailed, setHexFailed] = useState(false);
  const layoutView: MapLayoutView = hexBoard && !hexFailed ? "hex" : neural ? "neural" : "flat";
  // Each view reopens on the free camera the person left it at, until they move it or press Fit.
  const lastPlace = useLastPlaceCameras(placeRoot, canvasSelectedSlug !== null);
  const { held: heldCameras, moved: onFreeCameraMove } = lastPlace;
  const heldMapCamera = useMemo(() => ({ flat: heldCameras.flat ?? null, neural: heldCameras.neural ?? null }), [heldCameras]);
  const expandedParents =
    pathExpandedParents ?? (expandAllActive ? allExpandedParentIds : null) ?? spotlightExpandedParents ?? expandedParentSet;
  const overviewFit = expandAllActive ? "full" : "spine";
  const frameRef = useRef<HTMLDivElement | null>(null);
  const { nodes, edges } = ontologyMapGraph;
  // Flat and Neural light what the person's selection reaches; an agent's focus and a hover never ask.
  const selectionImpact = useSelectionImpact(layoutView === "hex" ? null : canvasSelectedSlug);
  const neuralIndirect = neural && (selectionImpact?.hops ?? 0) > 1;
  const flatPlacedStore = useFlatPlacedStore(vaultIdentity);
  const morph = useMapLayoutMorph({
    view: layoutView,
    reducedMotion,
    conceptCount: nodes.length,
    vaultKey: vaultIdentity,
    parentOf: () => (mapModel ? containmentParents(mapModel) : new Map()),
    anchorId: canvasSelectedSlug ?? null,
    degreeOf: () => conceptDegrees(edges),
    targetFor: (to) => (host, signal) =>
      predictMapLayoutTarget(
        to,
        { dataSourceKey, nodes, edges, hexPlacement: readHexPlacement(vaultIdentity), hexRelief: readHexRelief(), overviewFit, expandedParents, dialLabels },
        host,
        signal,
      ),
    frameRef,
  });
  const { onIncomingDrawn, onIncomingFailed } = morph;
  useEffect(() => (frameRef.current ? takesNoFallenPress(frameRef.current) : undefined), [morph.surface]);
  const onDrawnCountChange = useCallback(
    (drawn: number) => {
      handleMapFrameDrawn(drawn);
      if (drawn > 0) onIncomingDrawn();
    },
    [handleMapFrameDrawn, onIncomingDrawn],
  );
  const onArrangeFailed = useCallback(() => {
    completeMapNavigation(mapEntryTicket);
    onIncomingFailed();
  }, [mapEntryTicket, onIncomingFailed]);
  const select = (slug: string) => {
    setMeaningEditorState(null);
    setSelectedEdge(null);
    handleSelect(slug);
  };
  const clear = () => {
    setMeaningEditorState(null);
    setSelectedEdge(null);
    handleClose();
  };

  return (
    <ErrorBoundary
      onError={() => cancelMapNavigation(mapEntryTicket)}
      fallback={({ error, reset }) => (
        <WidgetErrorFallback
          error={error}
          onReset={reset}
          title={t('widgetError.mapTitle')}
          body={t('widgetError.body')}
          retryLabel={t('widgetError.retry')}
          className="h-full w-full"
        />
      )}
    >
      {morph.surface ? (
        // The surfaces' own ground beneath them, so the map's first painted frame keeps the hue the
        // chrome arrived on instead of cutting from the page's canvas to the map's.
        <div key={morph.surface} ref={frameRef} data-testid="topology-map-view" data-map-view={morph.surface} className="absolute inset-0 bg-[color:var(--map-canvas-bg-near)]">
          {morph.surface === "hex" ? (
            <ErrorBoundary onError={() => setHexFailed(true)} fallback={() => null}>
              <SilentSuspense>
                <TopologyHexBoardSurface
                  nodes={nodes}
                  edges={edges}
                  insightNodes={ontologyInsight?.nodes}
                  census={census}
                  keysBlocked={keysBlocked}
                  vaultKey={vaultIdentity}
                  selectedId={canvasSelectedSlug}
                  onSelect={select}
                  onPaneClick={clear}
                  onDrawnCountChange={onDrawnCountChange}
                  onArrangeFailed={onArrangeFailed}
                  reducedMotion={reducedMotion}
                  arrivedByMorph={morph.arrivedByMorph}
                  navigationSpeed={navigationSpeed}
                  fitViewToken={combinedFitToken + roomFitToken}
                  heldCamera={heldCameras.hex ?? null}
                  onFreeCameraMove={onFreeCameraMove}
                />
              </SilentSuspense>
            </ErrorBoundary>
          ) : !labelFont.ready ? null : (
          <OntologyMap
            nodes={nodes}
            edges={edges}
            flatPlacedStore={flatPlacedStore}
            dialLabels={dialLabelsInFont}
            evidenceStates={dialEvidence}
            onFlatDialChange={handleFlatDialChange}
            impactLens={impactLensActive}
            selectionImpact={selectionImpact}
            loadProgress={arriving ? loadProgress : null}
            placingTierRead={placingTierRead}
            relationCaptions={mapRelationCaptions}
            walkNoticeLabel={tTopologyKeyboardWalk("deadEnd")}
            focus={{ selectedSlug: canvasSelectedSlug }}
            dataSourceKey={dataSourceKey}
            assembleOnOpen={mapAssemblesOnOpen && !morph.arrivedByMorph}
            arrivingDocuments={arrivingDocuments}
            overviewFit={overviewFit}
            fitViewToken={combinedFitToken}
            roomFitToken={roomFitToken}
            heldCamera={heldMapCamera}
            onFreeCameraMove={onFreeCameraMove}
            onGrowthReplayingChange={setGrowthReplaying}
            spotlightFitToken={spotlightFitToken + constellationFitToken}
            constellationFocusId={routedConstellation?.id ?? null}
            selectionReframeToken={selectionReframeToken}
            relayoutToken={topologyRelayoutToken}
            onSelectEdge={(edge) => {
              setFullDetailSlug(null);
              setHoverEdge(null);
              if (selectedOntologyNode) handleClose();
              setSelectedEdge(selectedOntologyNode ? { ...edge, openedFromId: selectedOntologyNode.id } : edge);
            }}
            onHoverEdge={handleHoverEdge}
            selectedEdge={selectedEdge && relationEndRead === null ? { sourceId: selectedEdge.sourceId, targetId: selectedEdge.targetId, relationType: selectedEdge.relationType } : null}
            previewEdge={mapRelationPreview}
            onSelect={select}
            onOpen={handleExpandRequest}
            onPaneClick={clear}
            onVisibleCountChange={setTopologyVisibleCount}
            onDrawnCountChange={onDrawnCountChange}
            onArrangeFailed={onArrangeFailed}
            onGraphStatsChange={handleTopologyGraphStatsChange}
            onContextMenuNode={handleContextMenuNode}
            onContextMenuPane={canCreateNode ? () => openCreateNode() : undefined}
            minimal={localGraphRoot !== null}
            agentFocusNodeId={agentFocusNodeId}
            agentMarksFolder={gitVaultPath}
            agentTagWords={agentTagWords}
            spotlightIds={mapLensIds}
            lensMarks={neural ? null : lensMarks}
            lensOpen={!neural && lensOpen}
            lensAsk={neural ? null : lensAsk}
            visitsOpen={!neural && visitsOpen}
            keysBlocked={keysBlocked}
            lensSelectedId={neural ? null : lensSelectedId}
            lensFit={outsideOnMap?.fit}
            lensLines={neural ? null : outsideOnMap?.lines}
            chosenLensLine={outsideOnMap?.chosen}
            pointedLensLine={pointedLensLine}
            onLensLinePress={outsideOnMap?.onPress}
            onLensLinePoint={outsideOnMap?.onPoint}
            onLensStands={outsideOnMap?.onStands}
            mapLensKind={mapLensKind}
            pathEdgeIds={pathLensEdgeIds}
            expandedParents={expandedParents}
            onToggleCluster={handleToggleCluster}
            onHoverCluster={handleHoverCluster}
            clusterHint={t('cluster.hint')}
            realmRootId={resolvedRealmSlug}
            onEnterRealm={handleEnterRealm}
            indexExpanded={renderedIndexState === "expanded"}
            realmEnterLabel={t('realm.enterAction')}
            realmEnterTooltip={t('realm.enterTooltip')}
            realmCaption={realmCaption}
            clusterBarLabels={clusterBarLabels}
            canvasLabel={t('canvas.ariaLabel')}
            visitedTrail={footprintVisitedIds}
            trailLensActiveRef={footprintLensActiveRef}
            trailHoverNodeIdRef={footprintBrushNodeIdRef}
            panelHoverNodeIdRef={panelHoverNodeIdRef}
            tierReveal={audiencePlain ? PLAIN_TIER_REVEAL : undefined}
            overlayOpen={ontologySearchOpen}
            view3d={neural}
            domeEvidence={evidenceStates}
            neuralLabels={neuralLabels}
            // Seated in the bottom-left legend beside the coverage fact, clear of the camera group.
            domeLightLegend={flatKeySlot ? createPortal(
              <TopologyNeuralLegend
                evidence={mapEvidence}
                nodes={nodes}
                concepts={ontologyInsight?.nodes}
                focused={canvasSelectedSlug !== null}
                indirect={neuralIndirect}
              />,
              flatKeySlot,
            ) : null}
            detailPanelVisible={nodePanelMounted || relationEndRead !== null}
            navigationSpeed={navigationSpeed}
          />
          )}
        </div>
      ) : null}
      {morph.overlay ? (
        <MapLayoutMorphOverlay
          key={morph.overlay.id}
          job={morph.overlay.job}
          holding={morph.overlay.holding}
          arrangeFailed={morph.overlay.arrangeFailed}
          onTravelEnd={morph.overlay.onTravelEnd}
          onDone={morph.overlay.onDone}
        />
      ) : null}
      {flatKeySlot && morph.surface === "map" && !morph.overlay && !neural
        ? createPortal(<TopologyFlatKey evidence={mapEvidence} nodes={nodes} concepts={ontologyInsight?.nodes} selected={canvasSelectedSlug !== null} isInDomain={canvasSelectedSlug !== null && nodes.some(({ id, kind }) => id === canvasSelectedSlug && kind === "domain")} lineKinds={flatLineKinds} links={flatLinks} agentMarksFolder={gitVaultPath} />, flatKeySlot)
        : null}
      {hexBoard && hexFailed ? (
        <p
          role="status"
          data-testid="hex-board-failed-note"
          className="pointer-events-none absolute left-1/2 top-24 -translate-x-1/2 rounded-chip bg-[color:var(--chrome-surface)] px-3 py-1.5 text-label text-[color:var(--map-panel-text-secondary)]"
        >
          {t("hexBoard.failed")}
        </p>
      ) : null}
    </ErrorBoundary>
  );
}

const hearNothing = () => () => {};
const noLine = () => null;

/** The line a row of the lens's list points at. */
function usePointedInList(onMap: OutsideOnMap | null) {
  return useSyncExternalStore(onMap?.sight.subscribe ?? hearNothing, onMap ? () => onMap.lineOf(onMap.sight.get().pointedInList) : noLine);
}
