import { shouldSuppressGlobalShortcuts } from "../lib/keyboard/blocking-surface";
import type { VaultAgentPrefill } from "../model/agent/agent-chat-door";
import { useMapFeatures } from "../model/map-features/use-map-features";
import { usePanelQuestion } from "../model/map-features/use-panel-question";
import { useMapAnalysisChip } from "../model/map-readouts/use-map-analysis-chip";
import { useFirstMapRun } from "../model/agent/use-first-map-run";
import { useTopologyAgentActivity } from "../model/agent/use-topology-agent-activity";
import { useChatSuggestions } from "../model/agent/use-chat-suggestions";
import { useChangedSourceConcepts } from "../model/use-changed-source-concepts";
import { useTopologyAgentOrchestration } from "../model/agent/use-topology-agent-orchestration";
import { useMapRelationCaptions } from "../model/agent/use-map-relation-captions";
import { useMoruOnMap } from "../model/moru/use-moru-on-map";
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
import { TopologyAgentDock } from "./map-overlays/TopologyAgentDock";
import { TopologyCanvasSurface } from "./map-surfaces/TopologyCanvasSurface";
import { TopologyCommandChrome } from "./map-readouts/TopologyCommandChrome";
import { AgentWorkAnnouncer } from "./map-readouts/AgentWorkAnnouncer";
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
import { useAgentDockDefaultOpen } from "@/shared/lib/llm-connection/use-agent-dock-default";
import { useDocumentTitle } from "@/shared/lib/public-pages/use-document-title";
import { useLocalStorageBoolean } from "@/shared/lib/preferences/preference-storage/use-local-storage-boolean";
import { useHeldValue } from "@/shared/lib/render-timing/use-presence";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import { LiveAnnouncer, WidgetErrorFallback, useToast } from "@/shared/ui";
import { ErrorBoundary } from "@/shared/ui/fallbacks/error-boundary";
import { MapEntryLoadingVisual } from "@/shared/ui/fallbacks/map-entry-loading-visual";
import { RouteLoadingFallback } from "@/shared/ui/fallbacks/route-loading-fallback";
import { TitleBarDragStrip } from "@/shared/ui/layout/title-bar-drag-strip";
import { OPEN_SHORTCUTS_EVENT, useSurfaceRequest } from "@/shared/lib/keyboard/surface-requests";
import { useNavRailSettingsSlot } from "@/widgets/app-nav-rail";
import { useTranslations } from "use-intl";
import { lazy, startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useAcpRuntimeController } from "../model/agent/use-acp-runtime-controller";
import { useHomeRouteState } from "../model/route-state/use-home-route-state";
import { useMapViewSync } from "../model/route-state/use-map-view-sync";
import { useLastPlaceWrites, useMapLeftAt } from "../model/route-state/use-last-place";
import { letsSecondPressThrough, SECOND_PRESS_CLASS } from "../model/second-press";
import { useWorkaroundsLens } from "../model/workarounds/use-workarounds-lens";
import { usePlaceReplacesList } from "../model/workarounds/use-place-replaces-list";
import { useDockForFix, useMapRequestTakesDock } from "@/features/workarounds-fix";
import { useFailureSentence } from "@/shared/lib/failures/use-failure-sentence";
import { SilentSuspense } from "@/shared/ui/fallbacks/silent-suspense";
import { useHomeWorkbenchController } from "../model/use-home-workbench-controller";
import { useNodeDatasheetModel } from "../model/inspector/use-node-datasheet-model";
import { useConceptIndex } from "../model/index-panel/use-concept-index";
import { useTopologyGraphProjection } from "../model/map-canvas/use-topology-graph-projection";
import { isDeeplinkRouteState, showConceptRouteState, type HomeRouteState, type HomeSearch } from "../model/route-state/url-state";

import { AppSettingsMenu } from "@/widgets/app-settings-menu";
import { refreshIndexDependentTokens, resolveContainsParents } from "@/widgets/ontology-map";
import { type IndexPanelState } from "@/widgets/topology-index-panel";
import { useFootprintTrail } from "../model/trail/use-footprint-trail";
import { TopologyBlockingOverlays } from "./map-overlays/TopologyBlockingOverlays";
import { readStoredText, removeStoredText } from "@/shared/lib/preferences/preference-storage/browser-storage";



const MoruOnMap = lazy(() => import("./map-overlays/MoruOnMap").then((module) => ({ default: module.MoruOnMap })));
const WorkaroundsLens = lazy(() => import("@/widgets/workarounds-lens").then((module) => ({ default: module.WorkaroundsLens })));

const NO_NODES: readonly KnowledgeGraphNode[] = [];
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
  const homeWorkbenchController = useHomeWorkbenchController();
  const { setAcpChatOpen, acpDockFrameOpen } = homeWorkbenchController;
  /**
   * True only in the installed app with a key present (`null` = not known yet): a locked panel on a
   * machine without a key breaks the intent of "in view".
   */
  const agentDockDefaultOpen = useAgentDockDefaultOpen();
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
  const [shortcutsOpen, setShortcutsOpen] = useState(() => {
    if (readStoredText("demo:open-shortcuts", "session") !== "1") return false;
    removeStoredText("demo:open-shortcuts", "session");
    return true;
  });
  useSurfaceRequest(OPEN_SHORTCUTS_EVENT, () => {
    setShortcutsOpen(true);
    return true;
  });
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
  const [expandAllActive, setExpandAllActive] = useState(false);
  const renderProjects = projects;
  const topologyRouteControls = useTopologyRouteControls({
    expandedParentSlugs, expandAllActive, setExpandAllActive, setRouteState, setFitViewToken, indexState,
    selectedSlug, renderProjects, topologyPreferences
  });
  const { selectedProject, indexPanelCollapsedStored, handleChangeIndexDefaultCollapsed } = topologyRouteControls;
  const topologyVaultReadModel = useTopologyVaultReadModel({
    recentWindow, pathSourceSlug, pathTargetSlug, expandedParents: expandedParentSlugs, realmSlug, expandAllActive, setRouteState, setFitViewToken,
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
    footprintTrailStepCaptions,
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
  // Ambient chrome yields to a surface being read: the datasheet or the agent dock.
  const readoutStepsAside = Boolean(datasheetModel) || acpDockFrameOpen;
  const codeReaderRoom = useCodeReaderRoom();
  const topologyIndexPresentation = useTopologyIndexPresentation({
    datasheetModel, analysisMode, setRouteState, routeState, meaningEditorIntent, indexState,
    topologyCanvasFocus, topologyRouteControls, topologyVaultReadModel, homeWorkbenchController,
    topologyAuthoring, codeReaderRoom
  });
  const { indexSlotSwap, renderedIndexState } = topologyIndexPresentation;
  // Names only verified runtimes right after a folder opens; unmeasured ones would read as a
  // guarantee.
  // `isGuardedRuntime` is the one decision, shared with the Agents destination.
  const acpRuntimeController = useAcpRuntimeController(setAcpChatOpen, topologyVaultReadModel.gitVaultPath);
  const { chatWidth, acpRuntime } = acpRuntimeController;
  const changedSourceConcepts = useChangedSourceConcepts(topologyVaultReadModel.ontologyInsight?.nodes);
  const chatSuggestions = useChatSuggestions(projectSourceReadiness.state, changedSourceConcepts, acpDockFrameOpen || acpRuntimeController.chatMounted);
  const topologyAgentActivity = useTopologyAgentActivity({ topologyVaultReadModel, acpRuntimeController, topologyAuthoring });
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
  // Before `useDockMove` below tells the map its new room, which it measures with these tokens.
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.topologyIndex = renderedIndexState;
    // Refreshes only `--map-safe-inset-left`: a blanket cache drop on every selection forces a
    // costly style recalc.
    refreshIndexDependentTokens(root);
    return () => {
      delete root.dataset.topologyIndex;
    };
  }, [renderedIndexState]);
  useEffect(() => {
    // The fit is asked for here, after the tokens above have resized the free map, so the map
    // measures the new space in the render this state starts. A selection keeps its camera: an
    // overview fit would pull it off the selection.
    if (!neural && !acpDockFrameOpen && selectedSlugRef.current === null) {
      setRoomFitToken((count) => count + 1);
    }
  }, [renderedIndexState, neural, acpDockFrameOpen, selectedSlugRef]);
  const topologyInspectorState = useTopologyInspectorState({
    setExpandAllActive, setRouteState, nodeFocus, datasheetModel, mapModel, analysisMode, selectedSlug,
    topologyCanvasFocus, topologyVaultReadModel, topologyAuthoring, homeWorkbenchController,
    topologyIndexPresentation
  });
  const topologyAgentOrchestration = useTopologyAgentOrchestration({
    setOntologySearchOpen, setVaultAgentPrefill, routeState, agentDockTouchedRef, setRouteState,
    agentDockDefaultOpen, topologyVaultReadModel, topologyGraphProjection, acpRuntimeController,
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
  useDockForFix(acpRuntimeController.acpRuntime && gitVaultPath ? openCodingAgent : null);
  useMapRequestTakesDock(vaultAgentPrefill?.nonce ?? null);
  useMapRequestTakesDock(topologyAgentOrchestration.askPrefill?.nonce ?? null);
  useMapRequestTakesDock(acpRuntimeController.agentOpeningRequest?.nonce ?? null);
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
  const panelQuestion = usePanelQuestion(gitVaultPath, acpRuntimeController.setQuestionBasis);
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
    runtime: acpRuntimeController.acpRuntime,
    busy: Boolean(topologyAgentActivity.acpLiveWork),
    asked: panelQuestion,
    onOpenChat: openCodingAgent,
    onWrite: (slug) => { askToWrite(slug); void navigate(docsVaultAddress({ slug })); },
    onAddRelation: (sourceId, targetId) => topologyAuthoring.openMeaningEditor({ sourceId, targetId }),
    onClosed: panelQuestion.forget,
    onAsk: (feature, { text, shown, label, title, refused, about, sourceRoot, stands, record }) => {
      const runtimeId = acpRuntimeController.acpRuntime?.id;
      if (!gitVaultPath || !runtimeId) return;
      const nonce = Date.now();
      const basis = { nonce, vaultPath: gitVaultPath, text, sourceRoot, label, title, refused, record };
      panelQuestion.begin(basis, { feature, about });
      acpRuntimeController.setQuestionBasis(basis);
      acpRuntimeController.setAgentOpeningRequest({ text, shown, nonce, scopeKey: JSON.stringify([gitVaultPath, 'meaning']), investigation: { runtimeId, revalidate: stands } });
    },
    onDraft: agentChatUsesRuntime || directProvider ? ({ text, label, title, sourceRoot }) => {
      if (sourceRoot !== null && gitVaultPath) acpRuntimeController.setQuestionBasis({ nonce: Date.now(), vaultPath: gitVaultPath, text, sourceRoot, label, title, refused: null, record: null });
      setVaultAgentPrefill({ text, nonce: Date.now(), context: { label, title, vaultPath: gitVaultPath } }); openVaultAgent();
    } : undefined,
  });
  const topologyNavigationActions = useTopologyNavigationActions({
    setExpandAllActive, setRouteState, topologyCanvasFocus, topologyPreferences,
    topologyAuthoring, topologyGraphProjection, topologyIndexPresentation, topologySourceReadiness,
    topologyAgentOrchestration, topologyInspectorState, acpRuntimeController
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
    agentLabel: acpRuntime?.label ?? null,
    sendToAgent: (text, folder) => {
      if (!gitVaultPath) return;
      acpRuntimeController.setAgentOpeningRequest({ text, shown: `${tWorkarounds('putOnMap')}: ${folder}`, nonce: Date.now(), scopeKey: JSON.stringify([gitVaultPath, 'meaning']) });
      openCodingAgent();
    },
    onFailed: (error) => toast.show(failureSentence(error, t('widgetError.body')).sentence, "error"),
    keysBlocked: {
      createNodeOpen: topologyAuthoring.createNodeOpen,
      agentAwaitingDecision: topologyAuthoring.acpTurnActivityFrame?.activity.state === "blocked",
    },
  });
  // With the lens open, a counted concept picked on the canvas opens its place, not the concept panel.
  const { selectConcept: selectLensConcept } = workaroundsLens;
  const canvasNavigationActions = useMemo(() => ({
    ...topologyNavigationActions,
    handleSelect: (slug: string, options?: Parameters<typeof topologyNavigationActions.handleSelect>[1]) => {
      if (selectLensConcept(slug)) return;
      topologyNavigationActions.handleSelect(slug, options);
    },
  }), [topologyNavigationActions, selectLensConcept]);
  // The lens's place inspector and the card that adds a concept stand where the concept panel does, so
  // each takes the right rail as that panel does: the top row recentres in the map left over and the
  // right-hand tiles step aside. The lens's place stands there beside an open dock too, unless it takes
  // the list's place below the row.
  const placeReplacesList = usePlaceReplacesList(agentDockOpen || runtimeChatOpen ? chatWidth.width : 0);
  const cardOwnsRightRail =
    (workaroundsLens.lensProps?.selectedPlaceId != null && !placeReplacesList) || (topologyAuthoring.createNodeOpen && !acpDockFrameOpen);
  const chromeInspectorState = useMemo(
    () =>
      cardOwnsRightRail && !topologyInspectorState.inspectorOwnsRightRail
        ? {
            ...topologyInspectorState,
            inspectorOwnsRightRail: true,
            topologyUtilityChromeState: "selected-node-inspector" as const,
            topologyUtilityLaneSuppressionContract: "selected-node-inspector-owns-right-rail" as const,
          }
        : topologyInspectorState,
    [cardOwnsRightRail, topologyInspectorState],
  );
  const { pageRef, moruRef, ...moru } = useMoruOnMap({ isPanelOpen: agentDockOpen, dockWidth: chatWidth.width, restoreKnown, vaultStatus: topologyVaultReadModel.vault.status, topologyAgentOrchestration, topologyAgentActivity, agentDockTouchedRef, folder: gitVaultPath, nodes: topologyVaultReadModel.ontologyInsight?.nodes });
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
    topologyVaultReadModel, questionBasis: acpRuntimeController.questionBasis,
  });
  const mapRelationCaptions = useMapRelationCaptions({
    agentDockOpen: acpDockFrameOpen, topologyPreferences, topologyVaultReadModel,
  });

  return (
    <main
      ref={pageRef}
      id="main"
      tabIndex={-1}
      // The right-pinned inspector stands in by the panel's width (`app/globals.css`), so the
      // two never cover each other.
      data-agent-panel-open={agentDockOpen ? 'true' : 'false'}
      // Both docks are sized by drag to one remembered width, which the reservation reads through
      // `--agent-panel-width`; the two branches never open at once.
      style={
        agentDockOpen || runtimeChatOpen
          ? ({ '--agent-panel-width': `${chatWidth.width}px`, '--agent-dock-reach': `${chatWidth.width}px` } as CSSProperties)
          : undefined
      }
      className="relative flex h-full w-full overflow-hidden bg-[color:var(--color-canvas)]"
    >
      {/* The map's column carries the map's own ground from the page's first frame: the map view
         mounts a task later, and the page's warm canvas showing until then cut to the map's cool
         ground in one frame. */}
      <div className="relative h-full min-w-0 flex-1 bg-[color:var(--map-canvas-bg-near)]">
        <h1 className="sr-only">
          {t('srHeading')}
        </h1>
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
            footprintTrailEntries={footprintTrailEntries}
            footprintTrailStepCaptions={footprintTrailStepCaptions}
            footprintPacketCopied={footprintPacketCopied}
            copyFootprintPacket={copyFootprintPacket}
            clearFootprintTrail={clearFootprintTrail}
            handleFootprintLens={handleFootprintLens}
            handleFootprintBrush={handleFootprintBrush}
            agentDockTouchedRef={agentDockTouchedRef}
            noFolderSettled={noFolderSettled}
            restoreKnown={restoreKnown}
            requestVaultOpen={requestVaultOpen}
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
            topologyIndexPresentation={topologyIndexPresentation}
            topologyExplorationLenses={topologyExplorationLenses}
            workaroundsLens={workaroundsLens}
          />
          <TopologyBlockingOverlays
            t={t}
            closeCreateNode={closeCreateNode}
            createNodePending={Boolean(createNodePending)} openDocsDrawer={() => setDocsDrawerOpen(true)}
          />
          {/* The lens's list takes the concept list's seat while it is open. */}
          {workaroundsLens.open ? null : <TopologyIndexSlot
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
            acpRuntimeController={acpRuntimeController}
            topologyAgentOrchestration={topologyAgentOrchestration}
            topologyCreateIntent={topologyCreateIntent}
          />}
        </>
        <TopologyCanvasSurface
          mapAnalysis={mapAnalysis}
          onCoverageShownChange={setCoverageShown}
          localGraphRoot={localGraphRoot}
          inAppTurnRunning={Boolean(topologyAgentActivity.acpLiveWork)}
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
          acpRuntimeController={acpRuntimeController}
          topologyVaultReadModel={topologyVaultReadModel}
          topologyAgentOrchestration={topologyAgentOrchestration}
          topologyPreferences={topologyPreferences}
          topologyGraphProjection={topologyGraphProjection}
          mapRelationCaptions={mapRelationCaptions}
          topologyNavigationActions={canvasNavigationActions}
          topologyRouteControls={topologyRouteControls}
          topologyInspectorState={topologyInspectorState}
          topologyCreateIntent={topologyCreateIntent}
          topologyIndexPresentation={topologyIndexPresentation}
          topologyExplorationLenses={topologyExplorationLenses}
          impactLensActive={impactMode !== "none" && selectedSlug !== null}
          selectionReframeToken={codeReaderRoom.seatToken}
          lensMarks={workaroundsLens.lensMarks}
          lensOpen={workaroundsLens.open}
          census={conceptIndex?.census ?? null}
          keysBlocked={shouldSuppressGlobalShortcuts({
            createNodeOpen: topologyAuthoring.createNodeOpen,
            agentAwaitingDecision: topologyAuthoring.acpTurnActivityFrame?.activity.state === "blocked",
          })}
          lensSelectedId={workaroundsLens.lensSelectedId}
        />
        {/* Every panel a press on the map can open: the second press of a double click passes through them. */}
        <div ref={letsSecondPressThrough} className={`contents ${SECOND_PRESS_CLASS}`}>
        {workaroundsLens.lensProps ? <SilentSuspense><WorkaroundsLens {...workaroundsLens.lensProps} placeReplacesList={placeReplacesList} /></SilentSuspense> : null}
        {/* The band over the ground moves the window, as every page's title bar does; the map pans
           from below it. Right after the ground, so the chrome stays above it. */}
        <TitleBarDragStrip place="map" />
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
          acpRuntimeController={acpRuntimeController}
          topologyRouteControls={topologyRouteControls}
          topologyExplorationLenses={topologyExplorationLenses}
          topologyCreateIntent={topologyCreateIntent}
          codeReaderRoom={codeReaderRoom}
        />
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
      <TopologyAgentDock
        firstMapReports={firstMap.reports}
        panelQuestion={panelQuestion}
        panelOpen={mapFeatures.open}
        host={moru.host}
        vaultAgentPrefill={vaultAgentPrefill}
        chatSuggestions={chatSuggestions}
        routeState={routeState}
        topologyVaultReadModel={topologyVaultReadModel}
        topologyPreferences={topologyPreferences}
        topologyAgentOrchestration={topologyAgentOrchestration}
        topologyNavigationActions={topologyNavigationActions}
        homeWorkbenchController={homeWorkbenchController}
        acpRuntimeController={acpRuntimeController}
        topologyAgentActivity={topologyAgentActivity}
        topologyTurnCapture={topologyTurnCapture}
        topologyAuthoring={topologyAuthoring}
        topologyCanvasFocus={topologyCanvasFocus}
      />
      {moru.isHere ? (
        <SilentSuspense>
          <MoruOnMap moruRef={moruRef} talk={moru.talk} isPanelOpen={agentDockOpen} arrival={moru.arrival} onPress={moru.press} onTakenOff={moru.takenOff} onShowConcept={(id) => topologyNavigationActions.handleSelect(id)} />
        </SilentSuspense>
      ) : null}
    </main>
  );
}
