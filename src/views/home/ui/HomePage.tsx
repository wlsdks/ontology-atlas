import { shouldSuppressGlobalShortcuts } from "../lib/keyboard/blocking-surface";
import { useMapFeatures } from "../model/map-features/use-map-features";
import { usePanelQuestion } from "../model/map-features/use-panel-question";
import { useMapAnalysisChip } from "../model/map-readouts/use-map-analysis-chip";
import { useFirstMapRun } from "../model/agent/use-first-map-run";
import { useTopologyAgentActivity } from "../model/agent/use-topology-agent-activity";
import { useChatSuggestions } from "../model/agent/use-chat-suggestions";
import { useChangedSourceConcepts } from "../model/use-changed-source-concepts";
import { useTopologyAgentOrchestration } from "../model/agent/use-topology-agent-orchestration";
import { useMapRelationCaptions } from "../model/agent/use-map-relation-captions";
import { BAR_END_BESIDE_THE_PANEL } from "../model/moru/follow-panel";
import { useMoruOfMap } from "../model/moru/use-moru-of-map";
import { useTopologyTurnCapture } from "../model/agent/use-topology-turn-capture";
import { useTopologyAssetPreload } from "../model/map-canvas/use-topology-asset-preload";
import { useTopologyAuthoring } from "../model/authoring/use-topology-authoring";
import { useTopologyCanvasFocus } from "../model/use-topology-canvas-focus";
import { useTopologyCreateIntent } from "../model/authoring/use-topology-create-intent";
import { useTopologyExplorationLenses } from "../model/map-canvas/use-topology-exploration-lenses";
import { useTopologyIndexPresentation } from "../model/index-panel/use-topology-index-presentation";
import { useCodeReaderRoom } from "../model/inspector/use-code-reader-room";
import { useTopologyInspectorState } from "../model/inspector/use-topology-inspector-state";
import { useTopologyKeyboard } from "../model/keyboard/use-topology-keyboard";
import { useTopologyNavigationActions } from "../model/use-topology-navigation-actions";
import { useTopologyPreferences } from "../model/use-topology-preferences";
import { useTopologyRouteControls } from "../model/route-state/use-topology-route-controls";
import { useTopologySceneControls } from "../model/map-canvas/use-topology-scene-controls";
import { useTopologySourceActions } from "../model/project-source/use-topology-source-actions";
import { useTopologySourceReadiness } from "../model/project-source/use-topology-source-readiness";
import { useTopologyVaultReadModel } from "../model/use-topology-vault-read-model";
import { useMapWaitsForFolder } from "../model/use-map-waits-for-folder";
import { TopologyCanvasSurface } from "./map-surfaces/TopologyCanvasSurface";
import { TopologyCommandChrome } from "./map-readouts/TopologyCommandChrome";
import { AgentWorkAnnouncer } from "./map-readouts/AgentWorkAnnouncer";
import { OutsideLensApart } from "./map-panels/OutsideLensApart";
import { TopologyIndexSlot } from "./map-panels/TopologyIndexSlot";
import { TopologyInspectorSurfaces } from "./map-panels/TopologyInspectorSurfaces";
import { TopologyUtilityOverlays } from "./map-overlays/TopologyUtilityOverlays";

import { useFirstRunRestoreKnown, useFirstRunNoFolderSettled } from "@/features/first-run-starter";
import { resolveNodeDocument, type KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { docsVaultAddress, showDocument } from "@/entities/docs-vault";
import { askToWrite } from "@/widgets/docs-vault";
import { useNavigate } from "@tanstack/react-router";
import { useProjects } from "@/features/project-data-source";
import { wroteInApp } from "@/shared/lib/edit-provenance/app-write-windows";
import { firstMapSource } from "@/shared/lib/vault-folder/project-vault-dir";
import { cancelMapNavigation, readMapNavigationPending } from "@/shared/lib/navigation/map-navigation-pending";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import { useDocumentTitle } from "@/shared/lib/public-pages/use-document-title";
import { useLocalStorageBoolean } from "@/shared/lib/preferences/preference-storage/use-local-storage-boolean";
import { useHeldValue } from "@/shared/lib/render-timing/use-presence";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import { LiveAnnouncer, WidgetErrorFallback, useToast } from "@/shared/ui";
import { ErrorBoundary } from "@/shared/ui/fallbacks/error-boundary";
import { MapEntryLoadingVisual } from "@/shared/ui/fallbacks/map-entry-loading-visual";
import { RouteLoadingFallback } from "@/shared/ui/fallbacks/route-loading-fallback";
import { TITLE_BAR_END_ROOM_VAR } from "@/shared/lib/overlays/right-dock-reserve";
import { ROOM_ON_THE_TITLE_BAR } from "@/features/moru";
import { useNavRailSettingsSlot } from "@/widgets/app-nav-rail";
import { useTranslations } from "use-intl";
import { lazy, startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useMapTalk } from "../model/agent/use-map-talk";
import type { QuestionBasis } from "../model/map-features/panel-questions";
import { useAppTalk, type VaultAgentPrefill } from "@/widgets/agent-talk-panel";
import { useHomeRouteState } from "../model/route-state/use-home-route-state";
import { useMapViewSync } from "../model/route-state/use-map-view-sync";
import { useLastPlaceWrites, useMapLeftAt } from "../model/route-state/use-last-place";
import { useAgentChanges, useAgentChangesPanel } from "../model/agent/use-agent-changes";
import { AgentChangesPanel } from "./map-readouts/AgentChangesPanel";
import { nodesByDocument } from "../lib/workarounds/lens-marks";
import { letsSecondPressThrough, SECOND_PRESS_CLASS } from "../model/second-press";
import { useWorkaroundsLens } from "../model/workarounds/use-workarounds-lens";
import { useOutsideLensDoor } from "../model/outside/use-outside-lens-door";
import { usePlaceReplacesList } from "../model/workarounds/use-place-replaces-list";
import { useDockForFix, useMapRequestTakesDock } from "@/features/workarounds-fix";
import { useFailureSentence } from "@/shared/lib/failures/use-failure-sentence";
import { SilentSuspense } from "@/shared/ui/fallbacks/silent-suspense";
import { useNodeDatasheetModel } from "../model/inspector/use-node-datasheet-model";
import { useConceptIndex } from "../model/index-panel/use-concept-index";
import { useTopologyGraphProjection } from "../model/map-canvas/use-topology-graph-projection";
import { isDeeplinkRouteState, showConceptRouteState, type HomeRouteState, type HomeSearch } from "../model/route-state/url-state";

import { AppSettingsMenu } from "@/widgets/app-settings-menu";
import { refreshIndexDependentTokens, resolveContainsParents } from "@/widgets/ontology-map";
import { type IndexPanelState } from "@/widgets/topology-index-panel";
import { useFootprintTrail } from "../model/trail/use-footprint-trail";
import { useVisitsPanel } from "../model/trail/use-visits-panel";
import { VisitsPanel } from "./map-panels/VisitsPanel";
import { TopologyBlockingOverlays } from "./map-overlays/TopologyBlockingOverlays";
import { readStoredText, removeStoredText } from "@/shared/lib/preferences/preference-storage/browser-storage";



const WorkaroundsLens = lazy(() => import("@/widgets/workarounds-lens").then((module) => ({ default: module.WorkaroundsLens })));

const NO_NODES: readonly KnowledgeGraphNode[] = [];
const keepConceptOpen = () => {};
const LEFT_PANEL_COLLAPSED_KEY = "demo:left-panel-collapsed:v2";
/**
 * Boot render gate: the first client commit renders the server fallback's `MapEntryLoadingVisual`
 * and the body follows in a `startTransition`, splitting the largest boot long task. A client mount
 * with no loader on screen holds it back for `--motion-base`, so a shorter boot shows none. SSG
 * goes straight to the body.
 */
export function HomePage({ search }: { search: HomeSearch }) {
  const tMapEntry = useTranslations('mapEntry');
  const tMapError = useTranslations('topology.widgetError');
  const [mapEntryTicket] = useState(() => readMapNavigationPending()?.id ?? null);
  // Only the first load splits: later arrivals already hold the map's code and graph, and
  // splitting them crossfades into a loading visual. `shared/lib/navigation/route-arrival-memory.ts` is empty
  // during static render and hydration, so the exported HTML and first commit are unchanged.
  const [bootedOnce, rememberBooted] = useArrivalMemory("home-map-booted", false);
  const [bootRenderReady, setBootRenderReady] = useState(bootedOnce);
  const [loaderOnScreen] = useState(() => typeof document === 'undefined' || document.querySelector('[data-testid="map-entry-fallback"]') !== null);
  const mapWaits = useMapWaitsForFolder(mapEntryTicket);
  useEffect(() => {
    rememberBooted(true);
    if (bootRenderReady) return;
    startTransition(() => setBootRenderReady(true));
  }, [bootRenderReady, rememberBooted]);
  if (mapWaits) return <RouteLoadingFallback />;
  if (!bootRenderReady) {
    const visual = (
      <MapEntryLoadingVisual
        title={tMapEntry('mapComing')}
        description={tMapEntry('loadingDetail')}
        headline={tMapEntry('headline')}
        lede={tMapEntry('lede')}
      />
    );
    return loaderOnScreen ? visual : (
      <div className="route-loading-in flex h-full min-h-full flex-1 flex-col" style={{ animationDelay: 'var(--motion-base)' }}>
        {visual}
      </div>
    );
  }
  return <ErrorBoundary
    onError={() => cancelMapNavigation(mapEntryTicket)}
    fallback={({ error, reset }) => (
      <WidgetErrorFallback error={error} onReset={reset} title={tMapError('mapTitle')} body={tMapError('body')} retryLabel={tMapError('retry')} className="h-full w-full" />
    )}
  ><HomePageImpl mapEntryTicket={mapEntryTicket} search={search} /></ErrorBoundary>;
}

function HomePageImpl({ mapEntryTicket, search }: { mapEntryTicket: number | null; search: HomeSearch }) {
  const topologyPreferences = useTopologyPreferences();
  const { t, siteT, relationLabelInRegister, activeLocale, neural } = topologyPreferences;
  const [localGraphStack, setLocalGraphStack] = useState<string[]>([]);
  // Held through the exit window, or the pill empties as it leaves. Keyed by the flattened stack,
  // since the array identity changes every render.
  const heldLocalGraphStack =
    useHeldValue(localGraphStack.length > 0 ? localGraphStack : null, localGraphStack.join('>')) ??
    [];
  const localGraphRoot =
    localGraphStack.length > 0 ? localGraphStack[localGraphStack.length - 1] : null;
  const [fitViewToken, setFitViewToken] = useState(0);
  /** Raised when the concept list opens or folds; a press of Fit raises the one above. */
  const [roomFitToken, setRoomFitToken] = useState(0);
  const [growthReplaying, setGrowthReplaying] = useState(false);
  const [topologyVisibleCount, setTopologyVisibleCount] = useState<number | null>(null);
  const [topologyGraphStats, setTopologyGraphStats] = useState<{
    key: string;
    nodes: number;
    relations: number;
  } | null>(null);
  const projectsQuery = useProjects();
  const projects = projectsQuery.projects;
  const projectsError = projectsQuery.error;
  const heldProjectsError = useHeldValue(projectsError);
  const [routeState, setRouteState] = useHomeRouteState(search);
  useMapViewSync(routeState.mapView, setRouteState);
  const { doors: homeWorkbenchController, runtimes: agentRuntimeController } = useAppTalk();
  const { talkDockFrameOpen } = homeWorkbenchController;
  /**
   * The user's own open or close beats the default, or a closed dock reopens when the key lookup
   * resolves.
   */
  const agentDockTouchedRef = useRef(false);
  // Opening goes through the one door (`openAgentChat`), which picks the branch, or two panels
  // open.
  // A first line handed in lands in the input unsent; `nonce` lets the same sentence land again.
  const [vaultAgentPrefill, setVaultAgentPrefill] = useState<VaultAgentPrefill | null>(null);
  // ⌘K on a project page leaves a sessionStorage flag; the lazy initializer opens the palette on
  // the first render. It runs only on the client, so SSR and hydration both see `false`.
  const [ontologySearchOpen, setOntologySearchOpen] = useState(() => {
    if (readStoredText("demo:open-search", "session") !== "1") return false;
    removeStoredText("demo:open-search", "session");
    return true;
  });
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [docsDrawerOpen, setDocsDrawerOpen] = useState(false);
  // Not read in a `useState` initializer, which mismatches hydration on the className;
  // `useSyncExternalStore` applies the stored value after mount.
  const leftPanelCollapsed = useLocalStorageBoolean(LEFT_PANEL_COLLAPSED_KEY, true);
  const [topologyRelayoutToken, setTopologyRelayoutToken] = useState(0);

  /**
   * An arrow key with nowhere to go gets one self-dismissing line through the existing toast, not a
   * new surface. The widget filters repeats (`shouldAnnounceDeadEnd`).
   */
  const toast = useToast();

  const preloadedImageUrlsRef = useRef(new Set<string>());
  const {
    activeCategory,
    selectedSlug,
    impactMode,
    analysisMode,
    pathSourceSlug,
    pathTargetSlug,
    createNodeIntent,
    meaningEditorIntent,
    meaningEditParam,
    indexState,
    expandedParents: expandedParentSlugs,
    realmSlug,
    recentWindow,
  } = routeState;
  // Expand all belongs to the inside of one concept: leaving it, however it is left, ends it.
  const [isAllExpanded, setExpandAllActive] = useState(false);
  const expandAllActive = isAllExpanded && realmSlug !== null;
  const renderProjects = projects;
  const topologyRouteControls = useTopologyRouteControls({
    expandedParentSlugs, expandAllActive, setExpandAllActive, setRouteState, setFitViewToken, indexState,
    selectedSlug, renderProjects
  });
  const { selectedProject, indexPanelCollapsedStored, handleChangeIndexDefaultCollapsed } = topologyRouteControls;
  const topologyVaultReadModel = useTopologyVaultReadModel({
    recentWindow, pathSourceSlug, pathTargetSlug, expandedParents: expandedParentSlugs, realmSlug, expandAllActive, setRouteState,
    selectedSlug, projectsQuery, toast, topologyRouteControls, topologyPreferences
  });
  const {
    vault, selectedOntologyNode, ontologyInsight, heldGraph, recentChanges, recentNotes, docFreshnessIndex, docFileDateIndex, docDatesReading,
    updatedAgoNowMs, spotlightOn, changedSlugs, dustySlugs, deeplinkSourceReady, handoffSource, vaultIdentity
  } = topologyVaultReadModel;
  useLastPlaceWrites(topologyVaultReadModel.placeRoot, search);
  useMapLeftAt(topologyVaultReadModel.vault.shownHandle, search);
  const vaultStatus = vault.status;
  const openVault = vault.open;
  // `AppNavRail` lives in the layout, so this page registers its settings node
  // through `useNavRailSettingsSlot`. The memo sits after `vault` and `changedSlugs`, which
  // the history tile reads.
  const navRailSettingsSlot = useMemo(
    () => (
      <AppSettingsMenu
        mode={vaultStatus === 'loaded' ? 'local' : 'no-folder'}
        triggerVariant="rail-tile"
        screenControls={{
          indexCollapsed: indexPanelCollapsedStored,
          onIndexCollapsedChange: handleChangeIndexDefaultCollapsed,
        }}
      />
    ),
    [
      indexPanelCollapsedStored,
      handleChangeIndexDefaultCollapsed,
      vaultStatus,
    ],
  );
  useNavRailSettingsSlot(navRailSettingsSlot);
  // With no folder open a quiet "switch to my data ⌘O" pill stays in the top row until a vault
  // connects.
  const noFolderSettled = useFirstRunNoFolderSettled();
  const restoreKnown = useFirstRunRestoreKnown();
  const requestVaultOpen = useCallback(() => {
    void openVault();
  }, [openVault]);
  const topologyAuthoring = useTopologyAuthoring({ setRouteState, selectedSlug, meaningEditorIntent, meaningEditParam, toast, topologyVaultReadModel, topologyPreferences });
  const {
    nodeEditTarget, agentActivityStatus, agentFocusNodeId, closeCreateNode,
  } = topologyAuthoring;
  const combinedFitToken = fitViewToken;
  // Static export cannot vary page metadata, so the selected context reaches the tab title here.
  useDocumentTitle(
    Array.from(
      new Set(
        [
          selectedProject?.name,
          selectedOntologyNode?.display ?? selectedOntologyNode?.title,
          t('documentTitle'),
          siteT('siteName'),
        ].filter((value): value is string => Boolean(value)),
      ),
    ).join(" · ") || null,
  );
  const conceptIndex = useConceptIndex(ontologyInsight);
  const topologyGraphProjection = useTopologyGraphProjection({
    projects: renderProjects,
    localGraphRoot,
    insight: ontologyInsight,
    heldGraph,
    census: conceptIndex?.census ?? null,
    spotlightOn,
    recentNodeIds: recentChanges.recentNodeIds,
    changedSlugs,
    dustySlugs,
    selectedProject,
    selectedOntologyNodeId: selectedOntologyNode?.id ?? null,
    relationOpenedFromId: topologyAuthoring.selectedEdge?.openedFromId ?? null,
    selectedSlug,
    deeplinkSourceReady,
    projectsLoaded: projectsQuery.loaded,
    realmSlug,
  });
  const { reverseDeps, ontologyMapGraph, mapModel, canvasSelectedSlug } = topologyGraphProjection;
  const topologyExplorationLenses = useTopologyExplorationLenses({
    routeState, setRouteState, topologyVaultReadModel, topologyGraphProjection, topologyRouteControls,
    foldsApply: neural || topologyGraphProjection.resolvedRealmSlug !== null,
  });

  const {
    footprintTrailEntries,
    footprintPacket,
    footprintVisitedIds,
    footprintPacketCopied,
    copyFootprintPacket,
    clearFootprintTrail,
    footprintLensActiveRef,
    footprintBrushNodeIdRef,
    handleFootprintLens,
    handleFootprintBrush,
  } = useFootprintTrail({
    trailScope: deeplinkSourceReady ? vaultIdentity : null,
    canvasSelectedSlug,
    graphNodes: ontologyMapGraph.nodes,
    insightNodes: ontologyInsight?.nodes,
    insightEdges: ontologyInsight?.edges,
    relationLabelOf: relationLabelInRegister,
  });
  const topologyCanvasFocus = useTopologyCanvasFocus({ topologyVaultReadModel });
  const topologyCreateIntent = useTopologyCreateIntent({
    placeRoot: topologyVaultReadModel.placeRoot, createNodeIntent, ontologySearchOpen, shortcutsOpen, setOntologySearchOpen,
    setShortcutsOpen, setDocsDrawerOpen, setRouteState, topologyAuthoring, topologyCanvasFocus
  });
  const { createNodePending } = topologyCreateIntent;
  // The parser preserves unknown keys, so this needs no schema change.
  const authoredSignificance = useMemo(() => {
    const value = nodeEditTarget?.frontmatter?.significance;
    return typeof value === "string" ? value : null;
  }, [nodeEditTarget]);
  const formatUpdatedLabel = useCallback(
    (key: string, count: number) => t(`nodeDatasheet.updated_${key}`, { count }),
    [t],
  );
  const tEditProvenance = useTranslations("editProvenance");
  const tWorkarounds = useTranslations('topology.workarounds');
  const tSummaryFreshness = useTranslations("summaryFreshness");
  const formatEditAgeLabel = useCallback(
    (key: string, count: number) => tEditProvenance(`age.${key}`, { count }),
    [tEditProvenance],
  );
  const { gitVaultPath: openRoot } = topologyVaultReadModel;
  const wroteInAppAt = useCallback((slug: string, atMs: number) => openRoot !== null && wroteInApp(openRoot, atMs, slug), [openRoot]);
  const { nodeFocus, datasheetModel } = useNodeDatasheetModel({
    locale: activeLocale,
    selectedOntologyNode,
    insight: ontologyInsight,
    mapModel,
    handoffSource,
    authoredSignificance,
    docFreshnessIndex,
    recentNotes,
    docFileDateIndex,
    docDatesReading,
    editBaselineScopeKey: deeplinkSourceReady ? vaultIdentity : null,
    updatedAgoNowMs,
    formatUpdatedLabel,
    agentActivityStatus,
    agentFocusNodeId,
    selfEditTimestamps: vault.selfEditTimestamps,
    wroteInAppAt,
    formatEditAgeLabel,
  });
  // The concept's panel or page shows its document, so news of that document needs no notice over it.
  const shownDocument = datasheetModel ? resolveNodeDocument(selectedOntologyNode).ownSlug : null;
  useEffect(() => (shownDocument === null ? undefined : showDocument(shownDocument)), [shownDocument]);
  const topologySourceReadiness = useTopologySourceReadiness({ topologyVaultReadModel, topologyPreferences });
  const { projectSourceReadiness } = topologySourceReadiness;
  const codeReaderRoom = useCodeReaderRoom();
  const topologyIndexPresentation = useTopologyIndexPresentation({
    datasheetModel, analysisMode, setRouteState, routeState, meaningEditorIntent, indexState,
    topologyCanvasFocus, topologyRouteControls, topologyVaultReadModel, homeWorkbenchController,
    topologyAuthoring, codeReaderRoom
  });
  const { indexSlotSwap, renderedIndexState } = topologyIndexPresentation;
  // Names only verified runtimes right after a folder opens; unmeasured ones would read as a
  // guarantee.
  // `hasTalk` is the one decision, shared with the Agents destination.
  /** What the conversation was last asked, or given to ask, from a panel of the map. */
  const [questionBasis, setQuestionBasis] = useState<QuestionBasis | null>(null);
  const { chatWidth, agentRuntime } = agentRuntimeController;
  /** What the panel takes of the page: the sheet ends the gap short of the window already. */
  const talkRoom = `calc(${chatWidth.width}px - var(--page-sheet-gap))`;
  const changedSourceConcepts = useChangedSourceConcepts(topologyVaultReadModel.ontologyInsight?.nodes);
  const chatSuggestions = useChatSuggestions(projectSourceReadiness.state, changedSourceConcepts, talkDockFrameOpen || agentRuntimeController.chatMounted);
  const topologyAgentActivity = useTopologyAgentActivity({ topologyVaultReadModel, agentRuntimeController, questionBasis, topologyAuthoring });
  const firstMap = useFirstMapRun({
    folder: topologyVaultReadModel.placeRoot,
    project: topologyVaultReadModel.placeRoot === null ? null : firstMapSource(topologyVaultReadModel.placeRoot),
    conceptCount: topologyVaultReadModel.ontologyInsight?.nodes.length ?? 0,
  });

  const indexSlotFrames: ReadonlyArray<{ state: IndexPanelState; exiting: boolean }> =
    indexSlotSwap.leaving === null
      ? [{ state: renderedIndexState, exiting: false }]
      : [
        { state: indexSlotSwap.leaving, exiting: true },
        { state: renderedIndexState, exiting: false },
      ];
  const selectedSlugRef = useLatestRef(selectedSlug);
  const agentChangesPanel = useAgentChangesPanel({ folder: topologyVaultReadModel.gitVaultPath, routeLens: routeState.lens, setRouteState });
  const { close: closeAgentChanges } = agentChangesPanel;
  const isLensRouted = routeState.lens !== null && topologyVaultReadModel.gitVaultPath !== null;
  const visits = useVisitsPanel({
    hasVisits: footprintTrailEntries.length > 1,
    isAnotherListOpen: agentChangesPanel.isOpen || isLensRouted,
    closeOtherLists: useCallback(() => {
      closeAgentChanges();
      setRouteState({ lens: null });
    }, [closeAgentChanges, setRouteState]),
    selectedConcept: canvasSelectedSlug,
  });
  // A list stands in the concept index's seat, so the map keeps the same room clear for it from its first fit.
  const leftSeatState = agentChangesPanel.isOpen || visits.isOpen || isLensRouted ? "expanded" : renderedIndexState;
  // Before the panel's movement tells the map its new room (`follow-panel.ts`), which it measures with these tokens.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.topologyIndex = leftSeatState;
    // Refreshes only `--map-safe-inset-left`: a blanket cache drop on every selection forces a
    // costly style recalc.
    refreshIndexDependentTokens(root);
    return () => {
      delete root.dataset.topologyIndex;
    };
  }, [leftSeatState]);
  useEffect(() => {
    // The fit is asked for here, after the tokens above have resized the free map, so the map
    // measures the new space in the render this state starts. A selection keeps its camera: an
    // overview fit would pull it off the selection.
    if (!neural && !talkDockFrameOpen && selectedSlugRef.current === null) {
      setRoomFitToken((count) => count + 1);
    }
  }, [leftSeatState, neural, talkDockFrameOpen, selectedSlugRef]);
  // Ambient chrome yields to a surface being read: the datasheet or the agent dock.
  const readoutStepsAside = (Boolean(datasheetModel) && !visits.isOpen) || talkDockFrameOpen;
  const topologyInspectorState = useTopologyInspectorState({
    setExpandAllActive, setRouteState, nodeFocus, datasheetModel, conceptIndex, mapModel, analysisMode, selectedSlug,
    topologyCanvasFocus, topologyVaultReadModel, topologyAuthoring, homeWorkbenchController,
    topologyIndexPresentation, talkWidthPx: chatWidth.width
  });
  const topologyAgentOrchestration = useTopologyAgentOrchestration({
    setOntologySearchOpen, setVaultAgentPrefill, routeState, agentDockTouchedRef, setRouteState,
    topologyVaultReadModel, topologyGraphProjection, agentRuntimeController,
    homeWorkbenchController, topologyAuthoring, topologyPreferences, topologyIndexPresentation, codeReaderRoom
  });
  const { agentDockOpen, runtimeChatOpen, closeVaultAgent, openVaultAgent, openCodingAgent, agentChatUsesRuntime, directProvider } = topologyAgentOrchestration;
  const askAgentFromSource = useCallback((text: string) => {
    setVaultAgentPrefill({ text, nonce: Date.now() });
    openVaultAgent();
  }, [openVaultAgent]);
  const topologySourceActions = useTopologySourceActions({
    toast, datasheetModel, topologyPreferences, topologySourceReadiness, topologyCanvasFocus,
    // Only a ready in-app tool can take the request now; anyone else gets it to paste into their own agent.
    askAgent: topologyAgentOrchestration.agentChatUsesRuntime ? askAgentFromSource : null,
  });
  const { setFullDetailSlug } = topologyCanvasFocus;
  const gitVaultPath = topologyVaultReadModel.gitVaultPath;
  const failureSentence = useFailureSentence();
  useDockForFix(agentRuntimeController.agentRuntime && gitVaultPath ? openCodingAgent : null);
  useMapRequestTakesDock(vaultAgentPrefill?.nonce ?? null);
  useMapRequestTakesDock(topologyAgentOrchestration.askPrefill?.nonce ?? null);
  // One that waited here before is no new press.
  const openingNonce = agentRuntimeController.agentOpeningRequest?.nonce ?? null;
  const [nonceOnArrival] = useState(openingNonce);
  useMapRequestTakesDock(openingNonce === nonceOnArrival ? null : openingNonce);
  const { resolvedRealmSlug } = topologyGraphProjection;
  const showingConcept = useCallback(
    (current: HomeRouteState, conceptId: string) =>
      showConceptRouteState(current, conceptId, resolvedRealmSlug, resolveContainsParents(ontologyMapGraph.edges)),
    [ontologyMapGraph, resolvedRealmSlug],
  );
  const mapAnalysis = useMapAnalysisChip(topologyVaultReadModel.vault, gitVaultPath);
  // The legend reports whether the coverage fact stands; when it does not, the folder popover carries it.
  const [coverageShown, setCoverageShown] = useState(true);
  const navigate = useNavigate({ from: "/$locale" });
  const panelQuestion = usePanelQuestion(gitVaultPath, setQuestionBasis);
  const mapFeatures = useMapFeatures({
    docs: topologyVaultReadModel.vault.manifest?.docs ?? [],
    nodes: topologyVaultReadModel.ontologyInsight?.nodes ?? [],
    selectedSlug: topologyVaultReadModel.selectedOntologyNode?.id ?? null,
    memberSlugs: topologyExplorationLenses.routedConstellation?.memberSlugs ?? null,
    vaultPath: gitVaultPath,
    vaultLoaded: topologyVaultReadModel.vault.status === 'loaded',
    memberSetName: topologyExplorationLenses.routedConstellation?.name ?? null,
    routeState, setRouteState,
    onOpen: () => { closeVaultAgent(); setFullDetailSlug(null); },
    onChooseScope: () => setOntologySearchOpen(true),
    scopeSearchOpen: ontologySearchOpen,
    runtime: agentRuntimeController.agentRuntime,
    busy: Boolean(topologyAgentActivity.agentLiveWork),
    asked: panelQuestion,
    onOpenChat: openCodingAgent,
    onWrite: (slug) => { askToWrite(slug); void navigate(docsVaultAddress({ slug })); },
    onAddRelation: (sourceId, targetId) => topologyAuthoring.openMeaningEditor({ sourceId, targetId }),
    onClosed: panelQuestion.forget,
    onAsk: (feature, { text, shown, label, title, refused, about, sourceRoot, stands, record }) => {
      const runtimeId = agentRuntimeController.agentRuntime?.id;
      if (!gitVaultPath || !runtimeId) return;
      const nonce = Date.now();
      const basis = { nonce, vaultPath: gitVaultPath, text, sourceRoot, label, title, refused, record };
      panelQuestion.begin(basis, { feature, about });
      setQuestionBasis(basis);
      agentRuntimeController.setAgentOpeningRequest({ text, shown, nonce, scopeKey: JSON.stringify([gitVaultPath, 'meaning']), investigation: { runtimeId, revalidate: stands } });
    },
    onDraft: agentChatUsesRuntime || directProvider ? ({ text, label, title, sourceRoot }) => {
      if (sourceRoot !== null && gitVaultPath) setQuestionBasis({ nonce: Date.now(), vaultPath: gitVaultPath, text, sourceRoot, label, title, refused: null, record: null });
      setVaultAgentPrefill({ text, nonce: Date.now(), context: { label, title, vaultPath: gitVaultPath } }); openVaultAgent();
    } : undefined,
  });
  const topologyNavigationActions = useTopologyNavigationActions({
    setExpandAllActive, setRouteState, topologyCanvasFocus, topologyPreferences,
    topologyAuthoring, topologyGraphProjection, topologyIndexPresentation, topologySourceReadiness,
    topologyAgentOrchestration, topologyInspectorState, agentRuntimeController
  });
  const workaroundsLens = useWorkaroundsLens({
    routeLens: routeState.lens,
    routePlaceId: routeState.lensPlaceId,
    pathShown: analysisMode === "path",
    showingConcept,
    openConceptId: topologyVaultReadModel.selectedOntologyNode?.id ?? null,
    leaveConcept: topologyNavigationActions.leaveConcept,
    setRouteState,
    vaultRoot: gitVaultPath,
    nodes: ontologyInsight?.nodes ?? NO_NODES,
    agentLabel: agentRuntime?.label ?? null,
    sendToAgent: (text, folder) => {
      if (!gitVaultPath) return;
      agentRuntimeController.setAgentOpeningRequest({ text, shown: `${tWorkarounds('putOnMap')}: ${folder}`, nonce: Date.now(), scopeKey: JSON.stringify([gitVaultPath, 'meaning']) });
      openCodingAgent();
    },
    onFailed: (error) => toast.show(failureSentence(error, t('widgetError.body')).sentence, "error"),
    keysBlocked: {
      createNodeOpen: topologyAuthoring.createNodeOpen,
      agentAwaitingDecision: topologyAuthoring.talkTurnActivityFrame?.activity.state === "blocked",
    },
  });
  const conceptByDocument = useMemo(() => nodesByDocument(ontologyInsight?.nodes ?? NO_NODES), [ontologyInsight?.nodes]);
  const outsideLens = useOutsideLensDoor({ routeLens: routeState.lens, vaultRoot: gitVaultPath, setRouteState });
  // With a lens open, a concept it counts or a line of it ends at chooses that, and opens no concept panel.
  const { selectConcept: selectCountedConcept } = workaroundsLens;
  const { selectConcept: selectLineAt, onMap: outsideOnMap } = outsideLens.onPage;
  // The walk is read without a chosen concept, whose panel and star would stand over it.
  const canvasProjection = useMemo(() => (visits.isOpen ? { ...topologyGraphProjection, canvasSelectedSlug: null } : topologyGraphProjection), [topologyGraphProjection, visits.isOpen]);
  const canvasNavigationActions = useMemo(() => ({
    ...topologyNavigationActions,
    handleSelect: (slug: string, options?: Parameters<typeof topologyNavigationActions.handleSelect>[1]) => {
      if (selectCountedConcept(slug) || selectLineAt(slug)) return;
      if (visits.isOpen && slug === canvasSelectedSlug) visits.close();
      else topologyNavigationActions.handleSelect(slug, options);
    },
    // The concept the list of visits stands in front of stays open behind it.
    handleClose: visits.isOpen ? keepConceptOpen : topologyNavigationActions.handleClose,
  }), [canvasSelectedSlug, topologyNavigationActions, selectCountedConcept, selectLineAt, visits]);
  // The lens's place inspector and the card that adds a concept stand where the concept panel does, so
  // each takes the right rail as that panel does: the top row recentres in the map left over and the
  // right-hand tiles step aside. The lens's place stands there beside an open dock too, unless it takes
  // the list's place below the row.
  const placeReplacesList = usePlaceReplacesList(agentDockOpen || runtimeChatOpen ? chatWidth.width : 0);
  const cardOwnsRightRail =
    (workaroundsLens.lensProps?.selectedPlaceId != null && !placeReplacesList) || topologyAuthoring.createNodeOpen;
  const chromeInspectorState = useMemo(
    () =>
      visits.isOpen && !cardOwnsRightRail
        ? { ...topologyInspectorState, inspectorOwnsRightRail: false, selectedNodeFocusActive: false, selectedEdgeOwnsRightRail: false, topologyUtilityChromeState: "visible" as const, topologyUtilityLaneSuppressionContract: undefined }
        : cardOwnsRightRail && !topologyInspectorState.inspectorOwnsRightRail
        ? {
            ...topologyInspectorState,
            inspectorOwnsRightRail: true,
            topologyUtilityChromeState: "selected-node-inspector" as const,
            topologyUtilityLaneSuppressionContract: "selected-node-inspector-owns-right-rail" as const,
          }
        : topologyInspectorState,
    [cardOwnsRightRail, topologyInspectorState, visits.isOpen],
  );
  const { pageRef, ...moru } = useMoruOfMap({ isPanelOpen: agentDockOpen, restoreKnown, vaultStatus: topologyVaultReadModel.vault.status, topologyAgentOrchestration, agentDockTouchedRef });
  const agentChanges = useAgentChanges({
    panel: agentChangesPanel, folder: gitVaultPath, liveWork: topologyAgentActivity.agentLiveWork, moru,
    nodes: ontologyInsight?.nodes ?? NO_NODES, openConceptId: topologyVaultReadModel.selectedOntologyNode?.id ?? null,
  });
  const topologyKeyboard = useTopologyKeyboard({
    setOntologySearchOpen, setShortcutsOpen, setDocsDrawerOpen,
    analysisMode, localGraphRoot, setLocalGraphStack, setRouteState, noFolderSettled, requestVaultOpen,
    toggleTalk: moru.toggleByKey,
    topologyGraphProjection, topologyNavigationActions, topologyAuthoring, topologyCanvasFocus,
    topologyRouteControls, topologyExplorationLenses, topologyAgentOrchestration,
    homeWorkbenchController
  });
  const topologySceneControls = useTopologySceneControls({
    pathSourceSlug, pathTargetSlug, analysisMode, expandAllActive, setRouteState, setExpandAllActive,
    setFitViewToken, mapEntryTicket, localGraphRoot, conceptIndex, topologyGraphStats,
    projectsQuery, activeCategory, topologyVisibleCount, setTopologyGraphStats, topologyExplorationLenses,
    topologyVaultReadModel, topologyGraphProjection, topologyRouteControls, topologyPreferences,
    topologyAuthoring, topologyCanvasFocus
  });
  useTopologyAssetPreload({ preloadedImageUrlsRef, selectedSlug, topologyGraphProjection });
  const topologyTurnCapture = useTopologyTurnCapture({
    topologyVaultReadModel, questionBasis,
  });
  const mapRelationCaptions = useMapRelationCaptions({
    agentDockOpen: talkDockFrameOpen, topologyPreferences, topologyVaultReadModel,
  });

  useMapTalk({
    firstMapReports: firstMap.reports, panelQuestion, panelOpen: mapFeatures.open, questionBasis, moru, vaultAgentPrefill, chatSuggestions,
    asksForPresentation: routeState.askBusinessFlow, doors: homeWorkbenchController, runtimes: agentRuntimeController,
    topologyCanvasFocus, topologyAuthoring, topologyTurnCapture, topologyAgentActivity, topologyNavigationActions, topologyAgentOrchestration, topologyVaultReadModel,
  });

  return (
    <main
      ref={pageRef}
      id="main"
      tabIndex={-1}
      // The right-pinned inspector stands in by the panel's width (`app/globals.css`), so the
      // two never cover each other.
      data-agent-panel-open={agentDockOpen ? 'true' : 'false'}
      // `overflow-clip`, not `hidden`: the talk's ground waits past the right edge, and what brings a control
      // into view would scroll the whole map sideways to it.
      // Both docks are sized by drag to one remembered width, which the reservation reads through
      // `--agent-panel-width`; the two branches never open at once.
      style={
        agentDockOpen || runtimeChatOpen
          ? ({ '--agent-panel-width': talkRoom, '--agent-dock-reach': talkRoom, [TITLE_BAR_END_ROOM_VAR]: `calc(${talkRoom} + ${BAR_END_BESIDE_THE_PANEL}px)` } as CSSProperties)
          : ({ [TITLE_BAR_END_ROOM_VAR]: `${moru.isInApp && !moru.isOff ? ROOM_ON_THE_TITLE_BAR.him : BAR_END_BESIDE_THE_PANEL}px` } as CSSProperties)
      }
      className="relative flex h-full w-full flex-col overflow-clip bg-[color:var(--frame-canvas)]"
    >
      <TopologyCommandChrome
        projectSourceReadiness={projectSourceReadiness}
        mapAnalysis={mapAnalysis}
        coverageHidden={!coverageShown}
        featureActions={mapFeatures.actions}
        selectedDocumentAddress={datasheetModel?.documentAddress ?? null}
        routeState={routeState}
        setRouteState={setRouteState}
        setVaultAgentPrefill={setVaultAgentPrefill}
        setOntologySearchOpen={setOntologySearchOpen}
        setTopologyRelayoutToken={setTopologyRelayoutToken}
        growthReplaying={growthReplaying}
        toast={toast}
        expandAllActive={expandAllActive}
        analysisMode={analysisMode}
        visitCount={footprintTrailEntries.length}
        visits={visits}
        agentDockTouchedRef={agentDockTouchedRef}
        restoreKnown={restoreKnown}
        topologyPreferences={topologyPreferences}
        topologyInspectorState={chromeInspectorState}
        topologyAuthoring={topologyAuthoring}
        topologyCanvasFocus={topologyCanvasFocus}
        topologyVaultReadModel={topologyVaultReadModel}
        topologyGraphProjection={topologyGraphProjection}
        topologyAgentOrchestration={topologyAgentOrchestration}
        topologySceneControls={topologySceneControls}
        topologyRouteControls={topologyRouteControls}
        topologyNavigationActions={topologyNavigationActions}
        topologyAgentActivity={topologyAgentActivity}
        moru={moru}
        topologyCreateIntent={topologyCreateIntent}
        topologyExplorationLenses={topologyExplorationLenses}
        workaroundsLens={workaroundsLens}
        outsideLens={outsideLens}
        agentChanges={agentChanges}
      />
      <div className="flex min-h-0 flex-1">
      {/* The map's column carries the map's own ground from the page's first frame: the map view
         mounts a task later, and the page's warm canvas showing until then cut to the map's cool
         ground in one frame. */}
      <div className="relative h-full min-w-0 flex-1 bg-[color:var(--map-canvas-bg-near)]">
        <LiveAnnouncer
          message={(() => {
            if (!selectedProject) return "";
            const deps = selectedProject.dependencies.length;
            const referenced = reverseDeps.get(selectedProject.slug)?.length ?? 0;
            return t('selectionAnnouncement', {
              name: selectedProject.name,
              deps,
              referenced,
            });
          })()}
        />
        <AgentWorkAnnouncer folder={gitVaultPath} nodes={topologyVaultReadModel.ontologyInsight?.nodes} chatOpen={agentDockOpen || moru.isHere} />
        <>
          <TopologyBlockingOverlays
            t={t}
            closeCreateNode={closeCreateNode}
            createNodePending={Boolean(createNodePending)} openDocsDrawer={() => setDocsDrawerOpen(true)}
          />
          {/* The lens's list takes the concept list's seat while it is open. */}
          {workaroundsLens.open || outsideLens.isOpen || agentChanges.isOpen || visits.isOpen ? null : <TopologyIndexSlot
            conceptIndex={conceptIndex}
            indexSlotFrames={indexSlotFrames}
            setRouteState={setRouteState}
            recentWindow={recentWindow}
            topologyCanvasFocus={topologyCanvasFocus}
            topologySceneControls={topologySceneControls}
            topologyGraphProjection={topologyGraphProjection}
            topologyVaultReadModel={topologyVaultReadModel}
            topologyNavigationActions={topologyNavigationActions}
            topologyRouteControls={topologyRouteControls}
            topologyPreferences={topologyPreferences}
            topologyAuthoring={topologyAuthoring}
            topologySourceReadiness={topologySourceReadiness}
            agentRuntimeController={agentRuntimeController}
            topologyAgentOrchestration={topologyAgentOrchestration}
            topologyCreateIntent={topologyCreateIntent}
          />}
        </>
        <TopologyCanvasSurface
          mapAnalysis={mapAnalysis}
          onCoverageShownChange={setCoverageShown}
          localGraphRoot={localGraphRoot}
          inAppTurnRunning={Boolean(topologyAgentActivity.agentLiveWork)}
          firstMapRun={firstMap.run}
          mapEntryTicket={mapEntryTicket}
          expandAllActive={expandAllActive}
          mapAssemblesOnOpen={!isDeeplinkRouteState(routeState)}
          combinedFitToken={combinedFitToken}
          roomFitToken={roomFitToken}
          setGrowthReplaying={setGrowthReplaying}
          topologyRelayoutToken={topologyRelayoutToken}
          setTopologyVisibleCount={setTopologyVisibleCount}
          footprintVisitedIds={footprintVisitedIds}
          footprintLensActiveRef={footprintLensActiveRef}
          footprintBrushNodeIdRef={footprintBrushNodeIdRef}
          ontologySearchOpen={ontologySearchOpen}
          setFitViewToken={setFitViewToken}
          setShortcutsOpen={setShortcutsOpen}
          renderProjects={renderProjects}
          leftPanelCollapsed={leftPanelCollapsed}
          localGraphStack={localGraphStack}
          setLocalGraphStack={setLocalGraphStack}
          heldLocalGraphStack={heldLocalGraphStack}
          topologyVisibleCount={topologyVisibleCount}
          readoutStepsAside={readoutStepsAside}
          rightPanelOpen={chromeInspectorState.inspectorOwnsRightRail || topologyAuthoring.createNodeOpen}
          requestVaultOpen={requestVaultOpen}
          topologyCanvasFocus={topologyCanvasFocus}
          topologySceneControls={topologySceneControls}
          topologyAuthoring={topologyAuthoring}
          agentRuntimeController={agentRuntimeController}
          topologyVaultReadModel={topologyVaultReadModel}
          topologyAgentOrchestration={topologyAgentOrchestration}
          topologyPreferences={topologyPreferences}
          topologyGraphProjection={canvasProjection}
          mapRelationCaptions={mapRelationCaptions}
          topologyNavigationActions={canvasNavigationActions}
          topologyRouteControls={topologyRouteControls}
          topologyInspectorState={chromeInspectorState}
          topologyCreateIntent={topologyCreateIntent}
          topologyIndexPresentation={topologyIndexPresentation}
          topologyExplorationLenses={topologyExplorationLenses}
          impactLensActive={impactMode !== "none" && selectedSlug !== null}
          selectionReframeToken={codeReaderRoom.seatToken}
          lensMarks={workaroundsLens.lensMarks ?? agentChanges.marks}
          lensOpen={workaroundsLens.open || agentChanges.isOpen || outsideOnMap !== null}
          lensAsk={workaroundsLens.open ? "workarounds" : agentChanges.isOpen ? agentChanges.turnId : outsideOnMap?.ask ?? null}
          outsideOnMap={outsideOnMap}
          visitsOpen={visits.isOpen}
          census={conceptIndex?.census ?? null}
          keysBlocked={shouldSuppressGlobalShortcuts({
            createNodeOpen: topologyAuthoring.createNodeOpen,
            agentAwaitingDecision: topologyAuthoring.talkTurnActivityFrame?.activity.state === "blocked",
          })}
          lensSelectedId={workaroundsLens.lensSelectedId}
        />
        {/* Every panel a press on the map can open: the second press of a double click passes through them. */}
        <div ref={letsSecondPressThrough} className={`contents ${SECOND_PRESS_CLASS}`}>
        <VisitsPanel
          open={visits.isOpen}
          entries={footprintTrailEntries}
          currentId={canvasSelectedSlug}
          copied={footprintPacketCopied}
          onGo={canvasNavigationActions.handleSelect}
          onClose={visits.close}
          onPutInChat={agentChatUsesRuntime || directProvider ? () => askAgentFromSource(footprintPacket()) : undefined}
          onCopy={() => void copyFootprintPacket()}
          onClear={() => {
            visits.close();
            clearFootprintTrail();
          }}
          onLensChange={handleFootprintLens}
          onHoverEntry={handleFootprintBrush}
        />
        {workaroundsLens.lensProps ? <SilentSuspense><WorkaroundsLens {...workaroundsLens.lensProps} placeReplacesList={placeReplacesList} /></SilentSuspense> : null}
        {outsideLens.isBrought ? <OutsideLensApart
          isOpen={outsideLens.isOpen}
          close={outsideLens.close}
          hearPage={outsideLens.hearPage}
          routeLine={routeState.lensLine}
          isPathShown={analysisMode === "path"}
          openConceptId={topologyVaultReadModel.selectedOntologyNode?.id ?? null}
          setRouteState={setRouteState}
          nodeByDocument={conceptByDocument}
          keysBlocked={{
            createNodeOpen: topologyAuthoring.createNodeOpen,
            agentAwaitingDecision: topologyAuthoring.talkTurnActivityFrame?.activity.state === "blocked",
          }}
          titleOfNode={(id) => { const node = ontologyInsight?.nodes.find((each) => each.id === id); return node?.display ?? node?.title; }}
        /> : null}
        <AgentChangesPanel
          isOpen={agentChanges.isOpen}
          feed={agentChanges.feed}
          turnId={agentChanges.turnId}
          onChooseTurn={agentChanges.chooseTurn}
          onOpenConcept={(slug) => {
            const node = conceptByDocument.get(slug);
            if (node) topologyNavigationActions.handleSelect(node.id);
          }}
          onOpenConversation={topologyAgentOrchestration.openVaultAgent}
          onOpenTidyList={() => {
            agentChanges.close();
            setRouteState({ indexState: "expanded" });
          }}
          onClose={agentChanges.close}
        />
        <div className={visits.isOpen ? "hidden" : "contents"}>
        <TopologyInspectorSurfaces
          topologyKeyboard={topologyKeyboard}
          featurePanelOpen={mapFeatures.open}
          featureActions={mapFeatures.actions}
          projectsError={projectsError}
          heldProjectsError={heldProjectsError}
          renderProjects={renderProjects}
          impactMode={impactMode}
          tEditProvenance={tEditProvenance}
          tSummaryFreshness={tSummaryFreshness}
          topologyPreferences={topologyPreferences}
          topologyAuthoring={topologyAuthoring}
          topologyNavigationActions={topologyNavigationActions}
          topologyInspectorState={topologyInspectorState}
          topologyCanvasFocus={topologyCanvasFocus}
          topologyVaultReadModel={topologyVaultReadModel}
          topologySourceReadiness={topologySourceReadiness}
          topologySourceActions={topologySourceActions}
          topologyGraphProjection={topologyGraphProjection}
          topologyAgentOrchestration={topologyAgentOrchestration}
          agentRuntimeController={agentRuntimeController}
          topologyRouteControls={topologyRouteControls}
          topologyExplorationLenses={topologyExplorationLenses}
          topologyCreateIntent={topologyCreateIntent}
          codeReaderRoom={codeReaderRoom}
        />
        </div>
        </div>
        {/* Node and project selections go through `handleSelect`, since the palette's
           default would leave the map for `/ontology/?node=`. The hotkeys come from
           the `useTypingShortcuts` call above. */}
        <TopologyUtilityOverlays
          concepts={ontologyInsight?.nodes}
          ontologySearchOpen={ontologySearchOpen}
          setOntologySearchOpen={setOntologySearchOpen}
          shortcutsOpen={shortcutsOpen}
          setShortcutsOpen={setShortcutsOpen}
          docsDrawerOpen={docsDrawerOpen}
          setDocsDrawerOpen={setDocsDrawerOpen}
          topologyPreferences={topologyPreferences}
          topologyAuthoring={topologyAuthoring}
          topologyNavigationActions={{ handleSelect: (id, options) => { mapFeatures.scopeChosen(id); topologyNavigationActions.handleSelect(id, options); } }}
          topologyRouteControls={topologyRouteControls}
          onAskAgent={agentChatUsesRuntime || directProvider ? topologyAgentOrchestration.askAgentAboutMissingName : undefined}
        />
      </div>
      {mapFeatures.panel}
      {/* The room the app's talk takes over this end of the map, there before the code that draws the
          talk has come. The map measures it as a panel, which it could not were it `aria-hidden`. */}
      <div data-talk-room="" data-topology-camera-obstacle="room" className="relative shrink-0" style={{ width: talkDockFrameOpen || topologyAgentOrchestration.keyChatOpen ? talkRoom : 0 }}>
        {/* The frame the talk stands on, which the map's sheet ends before; it slides with the panel. */}
        <div aria-hidden data-talk-ground="" className="beside-sheet absolute inset-y-0 left-0 z-20 w-[var(--talk-ground-width)]" style={{ '--talk-ground-width': talkRoom } as CSSProperties} />
      </div>
      </div>
    </main>
  );
}
