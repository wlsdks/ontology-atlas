import { useNavigate } from "@tanstack/react-router";
import type { MapFeatureAction } from "@/shared/lib/features/map-seat";
import { commandKey } from '@/shared/lib/keyboard/command-key';
import { josa } from '@/shared/lib/locale-text/ko-josa';
import type { AppAddress } from "@/shared/lib/navigation/app-address";
import { docsVaultAddress } from "@/entities/docs-vault";
import { buildTopologyReturnMarker } from "@/entities/knowledge-graph";
import { AgentActivityChip } from "@/features/agent-activity";
import { useProjectsDoorAddress } from "@/features/project-data-source";
import { buildConstellationAgentPrompt, useSavedConstellations } from "@/features/saved-constellations";
import { SwitcherHeaderFactContext } from "@/features/vault-switch";
import { isFixConversation, seatConversation } from "@/features/workarounds-fix";
import { Link } from '@/shared/ui/routing/link';
import { SilentSuspense } from "@/shared/ui/fallbacks/silent-suspense";
import { writeMapView } from "@/shared/lib/preferences/map-view-preferences";
import { armMapLayoutMorph } from "@/shared/lib/map-canvas/map-layout-morph-store";
import { VAULT_AGENT_PANEL_ID } from "@/shared/config/agent/agent-panel";
import { DESTINATION_ADDRESS } from "@/shared/config/destinations";
import { cn } from "@/shared/lib/cn";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import type { useToast } from "@/shared/ui";
import { ChromeChip } from "@/shared/ui";
import { ChromeGroup, ChromeSegment } from "@/shared/ui/controls/chrome-group";
import { CONTROL_PRESS_TRAVEL, CONTROL_TRANSITION } from "@/shared/ui/control-class";
import { AtlasSymbol } from "@/shared/ui/marks/brand-mark";
import { useWorkingConversation } from "@/widgets/agent-talk-panel";
import { AppSettingsMenu } from "@/widgets/app-settings-menu";
import { SavedConstellationsControl } from "@/widgets/saved-constellations";
import { SearchHint } from "@/widgets/search-hint";
import { ChevronDown, FolderOpen, History as HistoryIcon, MessageCircle } from "lucide-react";
import { lazy, useMemo, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { canCopyTopologyPathPacket } from "../../lib/map-canvas/topology-path-chip-state";
import { useMapToolbarTopReserve } from "../../model/map-canvas/use-map-toolbar-top-reserve";
import type { useMoruOfMap } from "../../model/moru/use-moru-of-map";
import type { useTopologyAgentActivity } from "../../model/agent/use-topology-agent-activity";
import type { useTopologyAgentOrchestration } from "../../model/agent/use-topology-agent-orchestration";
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
import type { MapAnalysisChipModel } from "../../lib/map-analysis/map-analysis-chip";
import { hasCoverageFact, MapCoverageFactLine } from "./MapCoverageFact";
import { MapRecheckLine } from "./MapRecheckLine";
import type { ProjectSourceReadiness } from "../../model/project-source/use-unbound-project-source";
import { recentConceptSets } from "./recent-concept-sets";
import { useFolderCrumb } from "@/shared/ui/layout/folder-crumb";
import { TopologyPathChip } from "./TopologyPathChip";
import { TopologyRealmChip } from "./TopologyRealmChip";
import { TopologyTrailChip, type TrailOpener } from "./TopologyTrailChip";
import { TopologyWorkaroundsChip, useKeptWorkaroundsChip } from "./TopologyWorkaroundsChip";
import { SET_CHIP_FOLD_CLASS, useToolbarFold } from "./use-toolbar-fold";
import type { WorkaroundsLensWiring } from "../../model/workarounds/use-workarounds-lens";

const MoruTile = lazy(() => import("./MoruWhileOff").then((module) => ({ default: module.MoruTile })));

/** The View menu lists this many saved concept sets; the rest wait behind Manage. */
const VIEW_MENU_RECENT_SETS = 2;

interface TopologyCommandChromeProps {
  projectSourceReadiness: ProjectSourceReadiness;
  /** The code-coverage fact; the folder popover carries it while the map's corner has no room. */
  mapAnalysis: MapAnalysisChipModel | null | undefined;
  coverageHidden: boolean;
  featureActions?: readonly MapFeatureAction[];
  /** The selected concept's own document, which the Documents chip opens; without one it opens the last read. */
  selectedDocumentAddress: AppAddress | null;
  routeState: import("@/views/home/model/route-state/url-state").HomeRouteState;
  setRouteState: (updater: Partial<import("@/views/home/model/route-state/url-state").HomeRouteState> | ((current: import("@/views/home/model/route-state/url-state").HomeRouteState) => import("@/views/home/model/route-state/url-state").HomeRouteState), options?: import("@/views/home/model/route-state/use-home-route-state").HomeRouteStateUpdateOptions | undefined) => void;
  setVaultAgentPrefill: React.Dispatch<React.SetStateAction<{ text: string; nonce: number; } | null>>;
  setOntologySearchOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setTopologyRelayoutToken: React.Dispatch<React.SetStateAction<number>>;
  growthReplaying: boolean;
  toast: ReturnType<typeof useToast>;
  expandAllActive: boolean;
  analysisMode: import("@/views/home/model/route-state/url-state").TopologyAnalysisMode;
  footprintTrailEntries: import("@/views/home/lib/trail/footprint-trail").FootprintTrailEntry[];
  footprintTrailStepCaptions: (import("@/views/home/lib/trail/footprint-trail").TrailStepCaption | null)[];
  footprintPacketCopied: boolean;
  copyFootprintPacket: () => Promise<void>;
  clearFootprintTrail: () => void;
  handleFootprintLens: (active: boolean) => void;
  handleFootprintBrush: (id: string | null) => void;
  agentDockTouchedRef: React.RefObject<boolean>;
  noFolderSettled: boolean;
  restoreKnown: boolean;
  requestVaultOpen: () => void;
  topologyAgentActivity: Pick<ReturnType<typeof useTopologyAgentActivity>, "agentLiveWork" | "workingConversation">;
  moru: Pick<ReturnType<typeof useMoruOfMap>, "isHere" | "isInApp" | "isOff" | "ownTalk" | "facts" | "press" | "wasSentOff">;
  topologyNavigationActions: Pick<ReturnType<typeof useTopologyNavigationActions>, "handleSelect">;
  topologyRouteControls: Pick<ReturnType<typeof useTopologyRouteControls>, "handleExitRealm" | "indexPanelCollapsedStored" | "handleChangeIndexDefaultCollapsed">;
  topologySceneControls: Pick<
    ReturnType<typeof useTopologySceneControls>,
    | "topologyOverlayState"
    | "handleToggleExpandAll"
    | "pathChipLabel"
    | "pathChipOutcome"
    | "pathChipState"
    | "pathPacketCopied"
    | "copyPathPacket"
    | "handleClearPath"
  >;
  topologyAgentOrchestration: Pick<ReturnType<typeof useTopologyAgentOrchestration>, "openVaultAgent" | "showTalk" | "agentDockOpen" | "hideTalk" | "agentChatUsesRuntime" | "directProvider">;
  topologyGraphProjection: Pick<ReturnType<typeof useTopologyGraphProjection>, "canvasSelectedSlug" | "resolvedRealmSlug" | "realmTitle">;
  topologyVaultReadModel: Pick<
    ReturnType<typeof useTopologyVaultReadModel>,
    | "vault"
    | "tAgent"
    | "spotlightOn"
    | "recentChanges"
    | "handleToggleSpotlight"
    | "spotlightNeedsVault"
    | "changedSlugs"
    | "ontologyInsight"
    | "gitVaultPath"
  >;
  topologyCanvasFocus: Pick<ReturnType<typeof useTopologyCanvasFocus>, "selectedRelationActive" | "setSelectedRelationActive">;
  topologyAuthoring: Pick<ReturnType<typeof useTopologyAuthoring>, "createNodeOpen" | "setSelectedEdge">;
  topologyInspectorState: Pick<
    ReturnType<typeof useTopologyInspectorState>,
    | "topologyUtilityChromeState"
    | "topologyUtilityChromeCompact"
    | "topologyUtilityLaneSuppressionContract"
    | "searchLaneCrowded"
    | "inspectorOwnsRightRail"
    | "activityInboxOpen"
    | "setActivityInboxOpen"
  >;
  topologyPreferences: Pick<ReturnType<typeof useTopologyPreferences>, "t" | "tAtlasGit">;
  topologyExplorationLenses: Pick<
    ReturnType<typeof useTopologyExplorationLenses>,
    | "constellationCandidates"
    | "routedConstellation"
    | "setActiveConstellation"
    | "setConstellationFitToken"
  >;
  topologyIndexPresentation: Pick<ReturnType<typeof useTopologyIndexPresentation>, "renderedIndexState">;
  topologyCreateIntent: Pick<ReturnType<typeof useTopologyCreateIntent>, "topologyBlockingOverlayState" | "createNodePending" | "topologyBlockingOverlayActive">;
  /** The workarounds lens's chip and View menu row. */
  workaroundsLens: Pick<WorkaroundsLensWiring, "open" | "toggle" | "chip" | "offered">;
}

export function TopologyCommandChrome({
  projectSourceReadiness, mapAnalysis, coverageHidden, featureActions, selectedDocumentAddress,
  routeState, setRouteState, setVaultAgentPrefill, setOntologySearchOpen, setTopologyRelayoutToken,
  growthReplaying, toast,
  expandAllActive, analysisMode, footprintTrailEntries,
  footprintTrailStepCaptions, footprintPacketCopied, copyFootprintPacket, clearFootprintTrail,
  handleFootprintLens, handleFootprintBrush, agentDockTouchedRef, noFolderSettled, restoreKnown, requestVaultOpen,
  topologyPreferences, topologyInspectorState, topologyAuthoring, topologyCanvasFocus,
  topologyVaultReadModel, topologyGraphProjection, topologyAgentOrchestration, topologySceneControls,
  topologyRouteControls, topologyNavigationActions, topologyAgentActivity, moru,
  topologyCreateIntent, topologyIndexPresentation, topologyExplorationLenses, workaroundsLens
}: TopologyCommandChromeProps) {
  const { topologyBlockingOverlayState, createNodePending, topologyBlockingOverlayActive } = topologyCreateIntent;
  const { renderedIndexState } = topologyIndexPresentation;
  const { constellationCandidates, routedConstellation, setActiveConstellation, setConstellationFitToken } = topologyExplorationLenses;

  const { t, tAtlasGit } = topologyPreferences;
  const {
    topologyUtilityChromeState, topologyUtilityChromeCompact, topologyUtilityLaneSuppressionContract,
    searchLaneCrowded, inspectorOwnsRightRail, activityInboxOpen,
    setActivityInboxOpen
  } = topologyInspectorState;
  const { createNodeOpen, setSelectedEdge } = topologyAuthoring;
  const { selectedRelationActive, setSelectedRelationActive } = topologyCanvasFocus;
  const {
    vault, tAgent, spotlightOn, recentChanges, handleToggleSpotlight,
    spotlightNeedsVault, changedSlugs, ontologyInsight, gitVaultPath
  } = topologyVaultReadModel;
  const { canvasSelectedSlug, resolvedRealmSlug, realmTitle } = topologyGraphProjection;
  const { openVaultAgent, showTalk, agentDockOpen, hideTalk, agentChatUsesRuntime, directProvider } = topologyAgentOrchestration;
  const { topologyOverlayState, handleToggleExpandAll, pathChipLabel, pathChipOutcome, pathChipState, pathPacketCopied, copyPathPacket, handleClearPath } = topologySceneControls;
  const { handleExitRealm, indexPanelCollapsedStored, handleChangeIndexDefaultCollapsed } = topologyRouteControls;
  const { handleSelect } = topologyNavigationActions;
  const { agentLiveWork, workingConversation } = topologyAgentActivity;
  const keptAtWork = useWorkingConversation(gitVaultPath);
  const openConversationAtWork = () => {
    // Of two at work, the one the status speaks of; one that no map draws yet tells it nothing.
    seatConversation(workingConversation() ?? keptAtWork ?? "");
    openVaultAgent();
  };
  const navigate = useNavigate({ from: "/$locale" });
  const domainsAddress = useProjectsDoorAddress() ?? DESTINATION_ADDRESS.projects;
  const folderSegment = useFolderCrumb("segment");
  const tSets = useTranslations("constellations");
  const conceptSetStore = useSavedConstellations(vault.status === 'loaded' ? vault.handle : null);
  const [conceptSetListOpen, setConceptSetListOpen] = useState(false);
  const viewSegmentRef = useRef<HTMLButtonElement | null>(null);
  const recentSets = useMemo(
    () => recentConceptSets(conceptSetStore.constellations, constellationCandidates, VIEW_MENU_RECENT_SETS),
    [conceptSetStore.constellations, constellationCandidates],
  );
  const focusConceptSet = (id: string, memberSlugs: ReadonlySet<string>) => {
    armMapLayoutMorph();
    writeMapView("flat");
    const name = conceptSetStore.constellations.find((set) => set.folder.id === id)?.folder.name ?? null;
    setActiveConstellation({ id, name, memberSlugs });
    setSelectedEdge(null);
    setSelectedRelationActive(false);
    setRouteState((current) => ({
      ...current,
      constellationIntent: id,
      selectedSlug: null,
      focusedHubSlug: null,
      analysisMode: 'overview',
      pathSourceSlug: null,
      pathTargetSlug: null,
      realmSlug: null,
    }));
    setConstellationFitToken((current) => current + 1);
  };
  const recentDisabled = !spotlightNeedsVault && !spotlightOn && !recentChanges.reading && recentChanges.recentNodeIds.size === 0;
  const [toolbarElement, setToolbarElement] = useState<HTMLDivElement | null>(null);
  useMapToolbarTopReserve(toolbarElement);
  /** In the app a panel at the right starts under Moru, so the row above it stays. */
  const rowRecedes = inspectorOwnsRightRail && !moru.isInApp;
  useToolbarFold(toolbarElement, inspectorOwnsRightRail);
  const [trailOpener, setTrailOpener] = useState<TrailOpener | null>(null);
  // A cleared history takes its list with it, so the next visit does not open it again.
  if (trailOpener !== null && footprintTrailEntries.length === 0) setTrailOpener(null);
  const workaroundsChip = useKeptWorkaroundsChip((vault.handle && getTauriVaultRootPath(vault.handle)) ?? null, workaroundsLens.chip);
  const [rightChromeReceded, setRightChromeReceded] = useState(false);
  if (rowRecedes && !rightChromeReceded) setRightChromeReceded(true);
  const rightChromeMotion = (arrival: string) =>
    rowRecedes ? "map-chrome-recede-out pointer-events-none" : `${rightChromeReceded ? "map-overlay-in" : arrival} pointer-events-auto`;

  return (<SwitcherHeaderFactContext.Provider value={mapAnalysis && coverageHidden && hasCoverageFact(mapAnalysis) ? <MapCoverageFactLine model={mapAnalysis} /> : null}>
    <div
      data-testid="topology-phone-brand"
      className={cn(
        "pointer-events-none absolute left-4 top-[22px] z-10 -translate-y-1/2 hidden",
        renderedIndexState === "expanded" && "hidden",
      )}
    >
      <div className="flex items-center gap-2">
        <AtlasSymbol
          size={26}
          alt=""
          aria-hidden="true"
          className="h-[26px] w-[26px] shrink-0 rounded-chip border border-[color:var(--color-border-soft)] object-cover"
        />
        <div
          className="min-w-0 overflow-hidden"
          // The utility lane (about 236px of content at `right-4`) and this label are separate
          // absolute overlays that `flex-wrap` cannot separate, so a vw-based cap keeps them apart.
          style={{ maxWidth: "max(0px, calc(100vw - 310px))" }}
        >
          <span
            translate="no"
            className="block truncate text-label text-[color:var(--color-text-quaternary)]"
          >
            ontology-atlas
          </span>
          <p className="mt-0.5 truncate text-label leading-label text-[color:var(--color-text-tertiary)]">
            {t('mobileTagline')}
          </p>
        </div>
      </div>
    </div>
    <div
      data-testid="topology-command-chrome"
      data-command-chrome-state={topologyUtilityChromeState}
      data-blocking-overlay-state={topologyBlockingOverlayState}
      data-create-node-intent-state={
        createNodeOpen
          ? "active-blocking-composer"
          : createNodePending
            ? "pending-writable-vault"
            : "idle"
      }
      data-attention-role={
        selectedRelationActive
          ? "demoted-utility"
          : topologyBlockingOverlayActive
            ? "demoted-under-blocking-overlay"
            : "utility-chrome"
      }
      data-utility-lane-height-token={
        topologyUtilityChromeCompact ? "--topology-utility-lane-height" : undefined
      }
      data-utility-lane-gap-token={
        topologyUtilityChromeCompact ? "--topology-utility-lane-gap" : undefined
      }
      data-utility-lane-compact-width-token={
        topologyUtilityChromeCompact ? "--topology-utility-lane-compact-width" : undefined
      }
      data-utility-lane-suppression-contract={
        topologyUtilityLaneSuppressionContract
      }
      className="contents"
    >
      {!selectedRelationActive ? (
        <>
          {/* Below `md` the utility lane hides while expanded INDEX owns the surface; settings
             stays reachable here. */}
          {!inspectorOwnsRightRail && renderedIndexState === "expanded" ? (
            <div
              className="pointer-events-auto absolute right-4 top-4 z-[var(--z-map-scrim)] hidden"
              data-testid="topology-mobile-settings"
            >
              <AppSettingsMenu
                mode={vault.status === 'loaded' ? 'local' : 'no-folder'}
                triggerVariant="chrome-tile"
                screenControls={{
                  indexCollapsed: indexPanelCollapsedStored,
                  onIndexCollapsedChange: handleChangeIndexDefaultCollapsed,
                }}
              />
            </div>
          ) : null}
          <div
            className={cn(
              // One line at every width: the command bar at the free map's left, the activity group at its
              // right. What stands between them gives way by measure (`use-toolbar-fold.ts`).
              "group/map-toolbar topology-ui-scale pointer-events-none absolute flex gap-4 right-[var(--chrome-inset)] top-[var(--chrome-inset)] flex-row items-start",
              // The free map starts one inset past INDEX, open or folded, or the first search tile
              // slides under the tab.
              renderedIndexState === "expanded"
                ? "left-[calc(var(--topology-index-width)+var(--topology-index-inset)*2)]"
                : "left-[calc(var(--topology-index-tab-width)+var(--topology-index-inset))]",
              // A lane popover lives in this stacking context, so while one shows the box rises
              // above INDEX (z-20, later in the DOM).
              activityInboxOpen ? "z-30" : "z-20 has-[[data-lane-popover=open]]:z-30",
            )}
            ref={setToolbarElement}
            data-testid="topology-top-toolbar"
            data-map-name-obstacle="controls"
            // Lane popovers clamp to this box, which already reserves INDEX, the inspector and the
            // dock seam.
            data-popover-boundary="free-map"
            data-agent-dock-adjacent-rail="true"
            data-right-inspector-reserve={
              inspectorOwnsRightRail ? "recenter-in-remaining-map" : undefined
            }
            data-left-index-reserve={
              renderedIndexState === "expanded" ? "recenter-in-remaining-map" : undefined
            }
          >
          <SearchHint
            className="self-start"
            folderSegment={folderSegment}
            openFolderSegment={noFolderSettled ? (
              <ChromeSegment
                onClick={requestVaultOpen}
                title={t('controls.switchToMyDataTooltip', { commandKey: commandKey() })}
                data-testid="topology-switch-to-my-data"
                icon={<FolderOpen aria-hidden className="text-[color:var(--color-indigo-accent)]" />}
                kbd={`${commandKey()}O`}
                tone="secondary"
              >
                {t('controls.switchToMyDataLabel')}
              </ChromeSegment>
            ) : undefined}
            recentSegment={
              // The seat the Recent lens held: the lens is a View menu row, and this line answers what to recheck.
              // The bundled example has no handle; the line still reads it, read only.
              vault.status === 'loaded' ? (
                <MapRecheckLine
                  nodes={ontologyInsight?.nodes}
                  vaultHandle={vault.handle ?? null}
                  readiness={projectSourceReadiness}
                  onSelectNode={(nodeId) => handleSelect(nodeId)}
                />
              ) : undefined
            }
            viewSegmentRef={viewSegmentRef}
            viewMenu={{
              conceptSets: recentSets.map(({ saved, memberSlugs }) => ({
                id: saved.folder.id,
                name: saved.folder.name,
                count: memberSlugs.size,
                countLabel: tSets('memberCount', { count: memberSlugs.size }),
                onSelect: () => focusConceptSet(saved.folder.id, memberSlugs),
              })),
              onManageConceptSets: () => setConceptSetListOpen(true),
              recentChanges: {
                days: recentChanges.windowDays,
                pressed: spotlightOn,
                blockedReason: recentDisabled ? t('controls.spotlightEmptyTooltip') : undefined,
                onToggle: handleToggleSpotlight,
              },
              history: footprintTrailEntries.length > 0 ? {
                label: t("footprint.heading"),
                count: footprintTrailEntries.length,
                onOpen: () => setTrailOpener("view"),
              } : undefined,
              workarounds: workaroundsLens.offered ? { pressed: workaroundsLens.open, onToggle: workaroundsLens.toggle } : undefined,
              onOpenDocuments: () => void navigate(selectedDocumentAddress ?? docsVaultAddress({
                via: canvasSelectedSlug ? buildTopologyReturnMarker(canvasSelectedSlug) : null,
              })),
              onOpenDomains: () => void navigate(domainsAddress),
            }}
            growthReplaying={growthReplaying}
            // No auto margin: from `md` this lane holds the free map's left edge and the activity
            // group's `ml-auto` the right, and it stays put while the inspector owns the right rail.
            density={topologyUtilityChromeCompact || searchLaneCrowded ? "compact-focus" : "default"}
            conceptSetChip={(
              <>
              <SavedConstellationsControl
                className={SET_CHIP_FOLD_CLASS}
                handle={vault.status === 'loaded' ? vault.handle : null}
                store={conceptSetStore}
                listOpen={conceptSetListOpen}
                onListOpenChange={setConceptSetListOpen}
                anchorRef={viewSegmentRef}
                candidates={constellationCandidates}
                selectedSlug={canvasSelectedSlug}
                intent={routeState.constellationIntent}
                activeId={routedConstellation?.id ?? null}
                onFocus={focusConceptSet}
                onClear={() => {
                  setActiveConstellation(null);
                  setRouteState({ constellationIntent: null });
                }}
                onPrepare={agentChatUsesRuntime || directProvider ? (saved) => {
                  setVaultAgentPrefill({
                    text: buildConstellationAgentPrompt(saved, {
                      vaultPath: vault.handle
                        ? getTauriVaultRootPath(vault.handle) ?? vault.handle.name
                        : null,
                    }),
                    nonce: Date.now(),
                  });
                  openVaultAgent();
                } : undefined}
              />
              {routedConstellation ? featureActions?.map(({ id, testId, label, icons, onOpen }) => (
                <ChromeChip
                  key={id}
                  className="pointer-events-auto shrink-0 whitespace-nowrap group-data-[toolbar-folded~=set-check-word]/map-toolbar:[&>[data-chip-label]]:hidden"
                  onClick={onOpen}
                  icon={<icons.chip size={14}/>}
                  aria-label={label}
                  title={label}
                  data-testid={`${testId}-set-entry`}
                >{label}</ChromeChip>
              )) : null}
              </>
            )}
            // Below `md` expanded INDEX is a full-bleed sheet, so the top chrome column is demoted
            // like the activity group.
            phoneSheetSuppressed={renderedIndexState === "expanded"}
            lensChip={
              workaroundsChip ? (
                <TopologyWorkaroundsChip chip={workaroundsChip} open={workaroundsLens.open} onToggle={workaroundsLens.toggle} />
              ) : undefined
            }
            mapHasNoConcepts={topologyOverlayState.kind === "structural-empty" && topologyOverlayState.emptyReason === "no-projects"}
            onOpenSearch={() => {
              setOntologySearchOpen(true);
            }}
            onRelayout={() => {
              setTopologyRelayoutToken((current) => current + 1);
              toast.show(t('controls.relayoutToast'), "info");
            }}
            onToggleExpandAll={resolvedRealmSlug !== null ? handleToggleExpandAll : undefined}
            allExpanded={expandAllActive}
            realmChip={
              resolvedRealmSlug && realmTitle ? (
                // "view only this" on screen, `realm` internally; `chipViewing` splits on a
                // sentinel so any locale works.
                <TopologyRealmChip
                  title={realmTitle}
                  beforeLabel={t("realm.chipViewing", { title: "\u0000" }).split("\u0000")[0] ?? ""}
                  afterLabel={t("realm.chipViewing", { title: "\u0000" }).split("\u0000")[1] ?? ""}
                  clearAriaLabel={t("realm.chipClear")}
                  onClear={handleExitRealm}
                />
              ) : undefined
            }
            pathChip={
              analysisMode === "path" && pathChipLabel ? (
                <TopologyPathChip
                  label={pathChipLabel}
                  outcome={pathChipOutcome}
                  resolved={canCopyTopologyPathPacket(pathChipState)}
                  copyPacketLabel={t("analysis.pathChipCopyPacket")}
                  copyPacketCopied={pathPacketCopied}
                  copyPacketAriaLabel={t("analysis.pathChipCopyPacketAriaLabel")}
                  copyPacketCopiedAriaLabel={t(
                    "analysis.pathChipCopyPacketCopiedAriaLabel",
                  )}
                  onCopyPacket={copyPathPacket}
                  clearAriaLabel={t("analysis.pathChipClear")}
                  onClear={handleClearPath}
                />
              ) : undefined
            }
            trailChip={
              // Appears from one visit: the handoff packet and the way back matter most right
              // after the first node.
              footprintTrailEntries.length >= 1 ? (
                <TopologyTrailChip
                  label={t("footprint.chipLabel", { count: footprintTrailEntries.length })}
                  hint={t("footprint.hint")}
                  opener={trailOpener}
                  onOpenerChange={setTrailOpener}
                  viewSegmentRef={viewSegmentRef}
                  entries={footprintTrailEntries}
                  stepCaptions={footprintTrailStepCaptions}
                  currentId={canvasSelectedSlug}
                  copied={footprintPacketCopied}
                  onFocusEntry={(id) => handleSelect(id)}
                  onCopyPacket={copyFootprintPacket}
                  onClear={clearFootprintTrail}
                  onLensChange={handleFootprintLens}
                  onHoverEntry={handleFootprintBrush}
                  labels={{
                    heading: t("footprint.heading"),
                    currentLabel: t("footprint.currentLabel"),
                    stepsAgoLabel: (count) => t("footprint.stepsAgoLabel", { count }),
                    rowAriaLabel: (title) => t("footprint.rowAriaLabel", { title, josa: josa(title, "direction") }),
                    stepUnrelatedLabel: t("footprint.stepUnrelated"),
                    copyLabel: t("footprint.copyLabel"),
                    copyAriaLabel: t("footprint.copyAriaLabel"),
                    copyCopiedAriaLabel: t("footprint.copyCopiedAriaLabel"),
                    clearLabel: t("footprint.clearLabel"),
                    clearConfirmLabel: t("footprint.clearConfirmLabel"),
                  }}
                />
              ) : undefined
            }
          />
          <div data-toolbar-right-column className={cn("relative flex shrink-0 flex-col items-end gap-4 transition-none ml-auto", !restoreKnown && "invisible")}>
              <div
                inert={rowRecedes}
                className={`${rightChromeMotion(restoreKnown ? "topology-chrome-in" : "")} shrink-0 flex-col items-end gap-2 ${renderedIndexState === "expanded" ? "flex" : "flex"}`}
                data-phone-sheet-utility-contract={
                  renderedIndexState === "expanded"
                    ? "hidden-below-md-while-index-sheet-owns-surface"
                    : undefined
                }
                data-testid="topology-utility-action-lane"
                data-utility-lane-density={
                  topologyUtilityChromeCompact ? "compact-focus" : "default"
                }
              >
                <div
                  className="relative flex items-center gap-[var(--topology-utility-lane-gap)]"
                  data-testid="topology-utility-action-row"
                >
                  {/* Below `lg` this tile leads to the same history destination the rail owns
                     at `lg+`, for every audience. */}
                  <Link
                    to="/$locale/git/"
                    aria-label={tAtlasGit('tileLabel')}
                    title={tAtlasGit('tileLabel')}
                    data-testid="topology-git-lg-tile"
                    className={`relative hidden size-[var(--chrome-tile-size)] items-center justify-center rounded-[var(--chrome-radius)] border border-[color:var(--chrome-border)] bg-[color:var(--chrome-surface)] text-[color:var(--color-text-tertiary)] shadow-[var(--chrome-shadow)] hover:border-[color:var(--color-border-strong)] hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--color-canvas)] ${CONTROL_TRANSITION} ${CONTROL_PRESS_TRAVEL}`}
                  >
                    <HistoryIcon className="size-[var(--topology-chrome-icon-size)]" aria-hidden />
                    {changedSlugs.size > 0 ? (
                      <span
                        aria-hidden="true"
                        data-testid="topology-git-lg-tile-dot"
                        className="absolute right-1.5 top-1 h-1.5 w-1.5 rounded-full bg-[color:var(--color-status-warning)]"
                      />
                    ) : null}
                  </Link>
                  <div className="hidden">
                    <AppSettingsMenu
                      mode={vault.status === 'loaded' ? 'local' : 'no-folder'}
                      triggerVariant="chrome-tile"
                      screenControls={{
                        indexCollapsed: indexPanelCollapsedStored,
                        onIndexCollapsedChange: handleChangeIndexDefaultCollapsed,
                      }}
                    />
                  </div>
                  {/* The activity group: the agent, then what it is doing and what it left. One
                     component owns both feeds, outside click and Escape. */}
                  <AgentActivityChip
                    className="pointer-events-auto"
                    groupLabel={t('controls.activityGroupAriaLabel')}
                    // Moru tells of the map's own talk alone; a fix at work and an agent outside are the chip's.
                    toldElsewhere={moru.isHere && !isFixConversation(keptAtWork) ? moru.ownTalk : null}
                    conversation={moru.isHere || moru.isOff ? undefined : (form) => (
                      <ChromeSegment
                        // The press closes what it opened.
                        onClick={() => {
                          agentDockTouchedRef.current = true;
                          if (agentDockOpen) {
                            hideTalk();
                            return;
                          }
                          showTalk();
                        }}
                        aria-expanded={agentDockOpen}
                        aria-controls={VAULT_AGENT_PANEL_ID}
                        // As the caret the word moves to the accessible name and the tooltip.
                        aria-label={form === "caret" ? tAgent('title') : undefined}
                        title={form === "caret" ? tAgent('title') : undefined}
                        data-testid="topology-vault-agent-toggle"
                        data-conversation-form={form}
                        active={agentDockOpen}
                        tone="secondary"
                        className={form === "caret" ? "-ml-1 px-1.5" : undefined}
                        icon={form === "caret"
                          ? <ChevronDown aria-hidden className="text-[color:var(--color-text-quaternary)]" />
                          : <MessageCircle aria-hidden />}
                      >
                        {/* The name comes only from `vaultAgentPanel.title`, shared by segment, aria and panel header. */}
                        {form === "entry" ? tAgent('title') : null}
                      </ChromeSegment>
                    )}
                    // Recedes with its row while an inspector owns the rail, but not from under an
                    // open notification panel: pressing a row there focuses its node, which raises
                    // the inspector.
                    suppressed={rowRecedes && !activityInboxOpen}
                    liveWork={agentLiveWork}
                    conversationOpen={agentDockOpen}
                    compact={topologyUtilityChromeCompact}
                    onOpenChange={setActivityInboxOpen}
                    onOpenNode={handleSelect}
                    onOpenConversation={openVaultAgent}
                    onOpenWork={keptAtWork === null ? undefined : openConversationAtWork}
                  />
                </div>
              </div>
              {/* Off, he leaves his door where he stood. */}
              {moru.isOff ? (
                <div className="pointer-events-auto absolute top-11 right-0">
                  <ChromeGroup aria-label={t('controls.activityGroupAriaLabel')} data-chrome-group="talk-door" className="empty:hidden">
                    <SilentSuspense><MoruTile facts={moru.facts} isTalkOpen={agentDockOpen} takesFocus={moru.wasSentOff} onPress={moru.press} /></SilentSuspense>
                  </ChromeGroup>
                </div>
              ) : null}
          </div>
          </div>
        </>
      ) : null}
    </div>
  </SwitcherHeaderFactContext.Provider>);
}
