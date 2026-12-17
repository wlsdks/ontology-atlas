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
import { cancelMapNavigation, completeMapNavigation } from "@/shared/lib/navigation/map-navigation-pending";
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
  predictMapLayoutTarget,
  predictTreeTarget,
  type FlatDialState,
} from "@/widgets/ontology-map";
import { lazy, useCallback, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useVaultLoadProgress } from "@/entities/vault-session";
import { mapLabelText, useBodyLabelFont } from "../../model/map-canvas/use-body-label-font";
import { useFlatRingMemory } from "../../model/map-canvas/use-flat-ring-memory";
import { readHexRelief } from "@/shared/lib/preferences/map-view-preferences";
import { readHexPlacement } from "../../model/map-canvas/hex-board-placement-store";
import { useMapEvidenceStates } from "@/features/vault-ontology";
import { useMapLayoutMorph } from "../../model/map-canvas/use-map-layout-morph";
import { TopologyNeuralLegend, useNeuralLabels } from "../map-readouts/TopologyNeuralLegend";
import { neuralImpactOfMapEdges } from "@/widgets/ontology-map";
import { TopologyFlatKey } from "../map-readouts/TopologyScopeReadout";

const TopologyHexBoardSurface = lazy(() => import("./TopologyHexBoardSurface").then((module) => ({ default: module.TopologyHexBoardSurface })));
const TopologyTreeSurface = lazy(() => import("./TopologyTreeSurface").then((module) => ({ default: module.TopologyTreeSurface })));

export interface TopologyMapRendererProps {
  localGraphRoot: string | null;
  mapEntryTicket: number | null;
  expandAllActive: boolean;
  mapAssemblesOnOpen: boolean;
  combinedFitToken: number;
  growthReplayToken: number;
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
  topologyGraphProjection: Pick<ReturnType<typeof useTopologyGraphProjection>, "ontologyMapGraph" | "canvasSelectedSlug" | "resolvedRealmSlug" | "synthEvidence">;
  topologyPreferences: Pick<
    ReturnType<typeof useTopologyPreferences>,
    | "t"
    | "tTopologyKeyboardWalk"
    | "hexBoard"
    | "reducedMotion"
    | "audiencePlain"
    | "glyphSet"
    | "canvasBackground"
    | "view3d"
    | "neural"
    | "footprint"
    | "expand"
    | "navigationSpeed"
  >;
  topologyVaultReadModel: Pick<
    ReturnType<typeof useTopologyVaultReadModel>,
    "deeplinkSourceReady" | "vaultIdentity" | "spotlightFitToken" | "selectedOntologyNode" | "ontologyInsight" | "vault"
  >;
  topologyAuthoring: Pick<
    ReturnType<typeof useTopologyAuthoring>,
    | "createNodeOpen"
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
    | "domeTierLabels"
    | "dialLabels"
  >;
  topologyCanvasFocus: Pick<ReturnType<typeof useTopologyCanvasFocus>, "setFullDetailSlug" | "handleContextMenuNode" | "panelHoverNodeIdRef">;
  topologyExplorationLenses: Pick<ReturnType<typeof useTopologyExplorationLenses>, "constellationFitToken" | "routedConstellation" | "spotlightExpandedParents">;
  topologyIndexPresentation: Pick<ReturnType<typeof useTopologyIndexPresentation>, "renderedIndexState">;
  topologyCreateIntent: Pick<ReturnType<typeof useTopologyCreateIntent>, "openCreateNode">;
  impactLensActive: boolean;
  /** Bumped when the code reader settles in its seat, so the selection slides clear of it. */
  selectionReframeToken: number;
  /** Where the flat map's key draws: the legend surface at the map's bottom-left inset. */
  flatKeySlot?: HTMLElement | null;
}

export function TopologyMapRenderer({
  localGraphRoot, mapEntryTicket, expandAllActive, mapAssemblesOnOpen, combinedFitToken, growthReplayToken, setGrowthReplaying,
  topologyRelayoutToken, setTopologyVisibleCount, footprintVisitedIds, footprintLensActiveRef,
  footprintBrushNodeIdRef, ontologySearchOpen, topologyInspectorState, topologyRouteControls,
  topologyNavigationActions, mapRelationCaptions, topologyGraphProjection, topologyPreferences,
  topologyVaultReadModel, topologyAuthoring, topologySceneControls, topologyCanvasFocus, topologyExplorationLenses,
  topologyIndexPresentation, topologyCreateIntent, impactLensActive, selectionReframeToken, flatKeySlot = null,
}: TopologyMapRendererProps) {
  const { t, tTopologyKeyboardWalk, hexBoard, reducedMotion, audiencePlain, glyphSet, canvasBackground, view3d, neural, footprint, expand, navigationSpeed } = topologyPreferences;
  const { ontologyMapGraph, canvasSelectedSlug, resolvedRealmSlug } = topologyGraphProjection;
  const { deeplinkSourceReady, vaultIdentity, spotlightFitToken, selectedOntologyNode, ontologyInsight, vault } = topologyVaultReadModel;
  const arrivingDocuments = vault.partialTotal;
  const arriving = arrivingDocuments > 0;
  const loadProgress = useVaultLoadProgress();
  const placingTierRead = useMemo(
    () => arriving && capabilityTierRead((ontologyInsight?.nodes ?? []).flatMap((node) => node.evidenceIds)),
    [arriving, ontologyInsight],
  );
  const {
    createNodeOpen, canCreateNode, setHoverEdge, setSelectedEdge, handleHoverEdge, selectedEdge,
    mapRelationPreview, setMeaningEditorState, agentFocusNodeId, handleHoverCluster,
  } = topologyAuthoring;
  const {
    handleExpandRequest, handleMapFrameDrawn, handleTopologyGraphStatsChange, mapLensIds, mapLensKind,
    pathLensEdgeIds, pathExpandedParents, allExpandedParentIds, realmCaption, clusterBarLabels, dialLabels,
  } = topologySceneControls;
  const { setFullDetailSlug, handleContextMenuNode, panelHoverNodeIdRef } = topologyCanvasFocus;
  const { constellationFitToken, routedConstellation, spotlightExpandedParents } = topologyExplorationLenses;
  const { renderedIndexState } = topologyIndexPresentation;
  const { openCreateNode } = topologyCreateIntent;
  const { handleClose, handleSelect } = topologyNavigationActions;
  const { expandedParentSet, handleToggleCluster, handleEnterRealm } = topologyRouteControls;
  const { nodePanelMounted } = topologyInspectorState;
  const measuredMapEvidence = useMapEvidenceStates({ nodes: ontologyInsight?.nodes, enabled: !hexBoard && (!view3d || neural) });
  const mapEvidence = topologyGraphProjection.synthEvidence ?? measuredMapEvidence;
  const evidenceStates = mapEvidence.availability === "measured" ? mapEvidence.states : null;
  const dialEvidence = mapEvidence.availability === "reading" ? null : mapEvidence.states;
  const neuralLabels = useNeuralLabels(mapEvidence.availability === "measured");
  const labelText = useMemo(() => mapLabelText(ontologyMapGraph.nodes, dialLabels), [ontologyMapGraph.nodes, dialLabels]);
  const labelFont = useBodyLabelFont(labelText);
  const dialLabelsInFont = useMemo(() => (labelFont.adopted && dialLabels ? { ...dialLabels } : dialLabels), [dialLabels, labelFont.adopted]);
  const [hiddenDependencyCount, setHiddenDependencyCount] = useState(0);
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
  const layoutView: MapLayoutView = hexBoard && !hexFailed ? "hex" : view3d ? (neural ? "neural" : "3d") : "flat";
  const expandedParents =
    pathExpandedParents ?? (expandAllActive ? allExpandedParentIds : null) ?? spotlightExpandedParents ?? expandedParentSet;
  const overviewFit = expandAllActive ? "full" : "spine";
  const frameRef = useRef<HTMLDivElement | null>(null);
  const { nodes, edges } = ontologyMapGraph;
  const neuralIndirect = useMemo(
    () => view3d && neural && canvasSelectedSlug !== null && neuralImpactOfMapEdges(edges, canvasSelectedSlug).hops > 1,
    [view3d, neural, canvasSelectedSlug, edges],
  );
  // Flat lights what the person's selection reaches; an agent's focus and a hover never ask for it.
  const flatSelectionImpact = useMemo(
    () => (layoutView === "flat" && canvasSelectedSlug !== null ? neuralImpactOfMapEdges(edges, canvasSelectedSlug) : null),
    [layoutView, canvasSelectedSlug, edges],
  );
  const flatRingMemory = useFlatRingMemory(vaultIdentity);
  const morph = useMapLayoutMorph({
    view: layoutView,
    reducedMotion,
    conceptCount: nodes.length,
    vaultKey: vaultIdentity,
    parentOf: () => containmentParents(nodes, edges),
    anchorId: canvasSelectedSlug ?? null,
    degreeOf: () => conceptDegrees(edges),
    targetFor: (to) => (host, signal) =>
      to === "3d" ? predictTreeTarget(nodes, edges, host) : predictMapLayoutTarget(
        to,
        { nodes, edges, hexPlacement: readHexPlacement(vaultIdentity), hexRelief: readHexRelief(), expandStructure: expand.structure, overviewFit, expandedParents, dialLabels, dialMemory: flatRingMemory.current() },
        host,
        signal,
      ),
    frameRef,
  });
  const { onIncomingDrawn, onIncomingFailed } = morph;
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
                  vaultKey={vaultIdentity}
                  selectedId={canvasSelectedSlug}
                  onSelect={select}
                  onPaneClick={clear}
                  onDrawnCountChange={onDrawnCountChange}
                  onArrangeFailed={onArrangeFailed}
                  reducedMotion={reducedMotion}
                  arrivedByMorph={morph.arrivedByMorph}
                  synthEvidence={topologyGraphProjection.synthEvidence}
                  navigationSpeed={navigationSpeed}
                />
              </SilentSuspense>
            </ErrorBoundary>
          ) : morph.surface === "tree" ? (
            <SilentSuspense>
              <TopologyTreeSurface
                nodes={nodes}
                edges={edges}
                insightNodes={ontologyInsight?.nodes}
                vaultKey={vaultIdentity}
                selectedId={canvasSelectedSlug}
                onSelect={select}
                onPaneClick={clear}
                onDrawnCountChange={onDrawnCountChange}
                onArrangeFailed={onArrangeFailed}
                onLaidOut={morph.onIncomingLaidOut}
                reducedMotion={reducedMotion}
                arrivedByMorph={morph.arrivedByMorph}
                synthEvidence={topologyGraphProjection.synthEvidence}
                navigationSpeed={navigationSpeed}
                fitToken={combinedFitToken}
                growthReplayToken={growthReplayToken}
                onGrowthReplayingChange={setGrowthReplaying}
              />
            </SilentSuspense>
          ) : !labelFont.ready ? null : (
          <OntologyMap
            nodes={nodes}
            edges={edges}
            flatRingMemory={flatRingMemory}
            dialLabels={dialLabelsInFont}
            evidenceStates={dialEvidence}
            onFlatDialChange={handleFlatDialChange}
            impactLens={impactLensActive}
            selectionImpact={flatSelectionImpact}
            loadProgress={arriving ? loadProgress : null}
            placingTierRead={placingTierRead}
            relationCaptions={mapRelationCaptions}
            walkNoticeLabel={tTopologyKeyboardWalk("deadEnd")}
            focus={{ selectedSlug: canvasSelectedSlug }}
            dataSourceKey={deeplinkSourceReady || arriving ? vaultIdentity : null}
            assembleOnOpen={mapAssemblesOnOpen && !morph.arrivedByMorph}
            arrivingDocuments={arrivingDocuments}
            overviewFit={overviewFit}
            fitViewToken={combinedFitToken}
            growthReplayToken={growthReplayToken}
            onGrowthReplayingChange={setGrowthReplaying}
            spotlightFitToken={spotlightFitToken + constellationFitToken}
            constellationFocusId={routedConstellation?.id ?? null}
            selectionReframeToken={selectionReframeToken}
            relayoutToken={topologyRelayoutToken}
            onSelectEdge={(edge) => {
              setFullDetailSlug(null);
              setHoverEdge(null);
              if (selectedOntologyNode) handleClose();
              setSelectedEdge(edge);
            }}
            onHoverEdge={handleHoverEdge}
            selectedEdge={selectedEdge ? { sourceId: selectedEdge.sourceId, targetId: selectedEdge.targetId, relationType: selectedEdge.relationType } : null}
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
            spotlightIds={mapLensIds}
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
            overlayOpen={!createNodeOpen && ontologySearchOpen}
            glyphSet={glyphSet}
            canvasBackground={canvasBackground}
            view3d={neural}
            mapArrangement="coupling"
            domeEvidence={evidenceStates}
            onHiddenDependenciesChange={setHiddenDependencyCount}
            neuralLabels={neuralLabels}
            // Seated in the bottom-left legend beside the coverage fact, clear of the camera group.
            domeLightLegend={flatKeySlot ? createPortal(
              <TopologyNeuralLegend
                evidence={mapEvidence}
                nodeIds={nodes.map((node) => node.id)}
                focused={canvasSelectedSlug !== null}
                indirect={neuralIndirect}
                hiddenDependencies={hiddenDependencyCount}
              />,
              flatKeySlot,
            ) : null}
            detailPanelVisible={nodePanelMounted}
            footprint={footprint}
            expand={expand}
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
        ? createPortal(<TopologyFlatKey evidence={mapEvidence} selected={canvasSelectedSlug !== null} lineKinds={flatLineKinds} links={flatLinks} />, flatKeySlot)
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
