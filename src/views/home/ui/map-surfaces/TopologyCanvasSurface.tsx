import type { useFirstMapRun } from "../../model/agent/use-first-map-run";
import type { TalkRuntimes } from "@/widgets/agent-talk-panel";
import type { useTopologyAgentOrchestration } from "../../model/agent/use-topology-agent-orchestration";
import type { useTopologyAuthoring } from "../../model/authoring/use-topology-authoring";
import type { useTopologyCanvasFocus } from "../../model/use-topology-canvas-focus";
import type { useTopologyCreateIntent } from "../../model/authoring/use-topology-create-intent";
import type { useTopologyGraphProjection } from "../../model/map-canvas/use-topology-graph-projection";
import type { useTopologyIndexPresentation } from "../../model/index-panel/use-topology-index-presentation";
import type { useTopologyInspectorState } from "../../model/inspector/use-topology-inspector-state";
import type { useTopologyNavigationActions } from "../../model/use-topology-navigation-actions";
import type { useTopologyPreferences } from "../../model/use-topology-preferences";
import type { useTopologySceneControls } from "../../model/map-canvas/use-topology-scene-controls";
import type { useTopologyVaultReadModel } from "../../model/use-topology-vault-read-model";

import { useLiftClearOfWorkCard } from "@/features/work-run";
import { RecentChangesNeedsVaultDialog } from "@/features/vault-ontology";
import { readDependencyCensus } from "@/widgets/ontology-map";
import { cn } from "@/shared/lib/cn";
import { Surface, controlClass } from "@/shared/ui";
import { FrameMeter } from "@/shared/ui/status/frame-meter";
import { useCallback, useMemo, useRef, useState, lazy } from "react";
import { SilentSuspense } from "@/shared/ui/fallbacks/silent-suspense";
import { TopologyScopeReadout } from "../map-readouts/TopologyScopeReadout";
import { MapLegendRow } from "../map-readouts/MapLegendRow";
import { hasCoverageFact, MapCoverageFact } from "../map-readouts/MapCoverageFact";
import type { MapAnalysisChipModel } from "../../lib/map-analysis/map-analysis-chip";
import { resolveMapScopeCount } from "../../lib/map-scope/resolve-count";
import { TopologyMapRenderer, type TopologyMapRendererProps } from "./TopologyMapRenderer";
import { TopologyNoMatchesState } from "../map-overlays/TopologyNoMatchesState";
import { noteLastPlaceCamera } from "@/shared/lib/navigation/last-place-store";
/** How far a panel at the map's right reaches in, with its gap: what stands at the map's foot ends before it. Below `lg` the panel is a sheet. */
const MAP_PANEL_REACH = "lg:[--map-panel-reach:calc(var(--topology-node-popover-right-inset)+var(--map-panel-width)+0.75rem)]";

const MapStartGround = lazy(() => import("@/widgets/map-start").then((m) => ({ default: m.MapStartGround })));
const MapStartSurface = lazy(() => import("./MapStartSurface").then((m) => ({ default: m.MapStartSurface })));
const MapCameraGroup = lazy(() => import("@/widgets/topology-controls").then((m) => ({ default: m.MapCameraGroup })));
const HubRail = lazy(() => import("@/widgets/topology-controls").then((m) => ({ default: m.HubRail })));

type TopologyCanvasSurfaceProps = TopologyMapRendererProps & {
  /** The code-coverage fact the legend carries beside the marks. */
  mapAnalysis: MapAnalysisChipModel | null | undefined;
  onCoverageShownChange: (shown: boolean) => void;
  /** A turn of the Map's own conversation is running. */
  inAppTurnRunning: boolean;
  firstMapRun: ReturnType<typeof useFirstMapRun>["run"];
  setFitViewToken: React.Dispatch<React.SetStateAction<number>>;
  setShortcutsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  renderProjects: import("@/entities/project/model/project").Project[];
  leftPanelCollapsed: boolean;
  localGraphStack: string[];
  setLocalGraphStack: React.Dispatch<React.SetStateAction<string[]>>;
  heldLocalGraphStack: string[];
  topologyVisibleCount: number | null;
  readoutStepsAside: boolean;
  /** A panel or a card stands at the map's right. */
  rightPanelOpen: boolean;
  requestVaultOpen: () => void;
  topologyInspectorState: Pick<
    ReturnType<typeof useTopologyInspectorState>,
    "selectedEdgeOwnsRightRail" | "selectedNodeFocusActive"
  >;
  topologyNavigationActions: Pick<ReturnType<typeof useTopologyNavigationActions>, "handleClose" | "handleSelect">;
  topologyGraphProjection: Pick<ReturnType<typeof useTopologyGraphProjection>, "canvasSelectedSlug" | "localGraphProjects" | "resolvedSelectionSlug">;
  topologyPreferences: Pick<ReturnType<typeof useTopologyPreferences>, "audiencePlain" | "neural" | "hexBoard">;
  topologyAgentOrchestration: Pick<ReturnType<typeof useTopologyAgentOrchestration>, "analyzePrompt" | "agentChatUsesRuntime" | "sendAnalyzeToAgent" | "openVaultAgent" | "agentDockOpen" | "hasEntered" | "directProvider">;
  topologyVaultReadModel: Pick<
    ReturnType<typeof useTopologyVaultReadModel>,
    "vault" | "recentNeedsVaultOpen" | "setRecentNeedsVaultOpen" | "needsVaultReason" | "setNeedsVaultReason" | "placeRoot"
  >;
  agentRuntimeController: Pick<TalkRuntimes, "agentRuntime" | "agentRuntimesPending" | "agentOpeningRequest">;
  topologyAuthoring: Pick<
    ReturnType<typeof useTopologyAuthoring>,
    "createNodeOpen" | "canCreateNode"
  >;
  topologySceneControls: Pick<
    ReturnType<typeof useTopologySceneControls>,
    | "topologyOverlayState"
    | "clearTopologyFilters"
    | "topologyRenderState"
    | "mapMountTaskReady"
    | "drawerOpen"
    | "realmActive"
  >;
  topologyCanvasFocus: Pick<ReturnType<typeof useTopologyCanvasFocus>, "handleCanvasPointerDownCapture" | "nodePopoverDismissed">;
  topologyIndexPresentation: Pick<ReturnType<typeof useTopologyIndexPresentation>, "readoutStackRef">;
  topologyCreateIntent: Pick<
    ReturnType<typeof useTopologyCreateIntent>,
    | "topologyCreateNodeBlockingActive"
    | "openCreateNodeWithKind"
    | "topologyBlockingOverlayActive"
  >;
};

export function TopologyCanvasSurface(props: TopologyCanvasSurfaceProps) {
  const {
    mapAnalysis, onCoverageShownChange, localGraphRoot, inAppTurnRunning, firstMapRun, setFitViewToken, setShortcutsOpen, renderProjects, leftPanelCollapsed, localGraphStack, setLocalGraphStack,
    heldLocalGraphStack, topologyVisibleCount, readoutStepsAside, rightPanelOpen,
    requestVaultOpen, topologyCanvasFocus, topologySceneControls, topologyAuthoring,
    agentRuntimeController, topologyVaultReadModel, topologyAgentOrchestration, topologyPreferences,
    topologyGraphProjection, topologyNavigationActions, topologyInspectorState,
    topologyCreateIntent, topologyIndexPresentation,
  } = props;
  const {
    topologyCreateNodeBlockingActive, openCreateNodeWithKind, topologyBlockingOverlayActive
  } = topologyCreateIntent;
  const { readoutStackRef } = topologyIndexPresentation;
  const { handleCanvasPointerDownCapture, nodePopoverDismissed } = topologyCanvasFocus;
  const {
    topologyOverlayState, clearTopologyFilters, topologyRenderState, mapMountTaskReady, drawerOpen, realmActive
  } = topologySceneControls;
  const { createNodeOpen, canCreateNode } = topologyAuthoring;
  const { agentRuntime, agentRuntimesPending, agentOpeningRequest } = agentRuntimeController;
  const {
    vault, recentNeedsVaultOpen, setRecentNeedsVaultOpen, needsVaultReason, setNeedsVaultReason, placeRoot
  } = topologyVaultReadModel;
  const { openVaultAgent } = topologyAgentOrchestration;
  const [flatKeySlot, setFlatKeySlot] = useState<HTMLDivElement | null>(null);
  const { neural, hexBoard } = topologyPreferences;
  const { canvasSelectedSlug, localGraphProjects, ontologyMapGraph, mapModel, resolvedRealmSlug } = topologyGraphProjection;
  const { handleClose, handleSelect } = topologyNavigationActions;
  const { selectedEdgeOwnsRightRail, selectedNodeFocusActive } = topologyInspectorState;
  const railRecedes = !neural && selectedNodeFocusActive;
  const [railReceded, setRailReceded] = useState(false);
  if (railRecedes && !railReceded) setRailReceded(true);
  // The camera group steps aside for a relation card or a composer that owns the corner.
  const cameraGroupShown = !(
    createNodeOpen ||
    topologyBlockingOverlayActive ||
    selectedEdgeOwnsRightRail ||
    (neural && selectedNodeFocusActive && !nodePopoverDismissed)
  );
  const railMotion = railRecedes ? "map-chrome-recede-out pointer-events-none" : `${railReceded ? "map-overlay-in " : ""}pointer-events-auto`;

  const readCensus = useCallback(() => (mapModel ? readDependencyCensus(mapModel) : null), [mapModel]);
  const scopeConceptCount = useMemo(() => {
    if (realmActive) return resolveMapScopeCount(ontologyMapGraph.nodes, ontologyMapGraph.edges, resolvedRealmSlug);
    return localGraphRoot === null ? ontologyMapGraph.nodes.length : null;
  }, [localGraphRoot, ontologyMapGraph.nodes, ontologyMapGraph.edges, realmActive, resolvedRealmSlug]);

  return (<>
    <div
      data-testid="topology-map-surface"
      onPointerDownCapture={handleCanvasPointerDownCapture}
      data-blocking-edit={topologyCreateNodeBlockingActive ? "true" : "false"}
      data-map-demoted={topologyCreateNodeBlockingActive ? "true" : "false"}
      data-map-dim-opacity={topologyCreateNodeBlockingActive ? "0.24" : "1"}
      data-map-dim-opacity-token={
        topologyCreateNodeBlockingActive ? "--topology-blocking-map-opacity" : undefined
      }
      data-map-filter-token={
        topologyCreateNodeBlockingActive ? "--topology-blocking-map-filter" : undefined
      }
      data-map-interaction-contract={
        topologyCreateNodeBlockingActive ? "suppressed-while-blocking-composer" : "interactive"
      }
      aria-hidden={topologyCreateNodeBlockingActive ? "true" : undefined}
      style={{
        opacity: topologyCreateNodeBlockingActive ? "var(--topology-blocking-map-opacity)" : 1,
        filter: topologyCreateNodeBlockingActive ? "var(--topology-blocking-map-filter)" : undefined,
      }}
      className={`absolute inset-0 transition-[opacity,filter] duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none ${topologyCreateNodeBlockingActive
        ? "pointer-events-none"
        : ""
        } ${rightPanelOpen ? MAP_PANEL_REACH : ""}`}
    >
      <>
        <div
          key={localGraphRoot ?? '__root__'}
          className="absolute inset-0 animate-[topologyFade_var(--motion-base)_var(--motion-ease)]"
        >
          {/* An empty vault never mounts the engine at all. */}
          {topologyOverlayState.kind === "structural-empty" ? <SilentSuspense><MapStartGround /></SilentSuspense> : null}
          {topologyOverlayState.kind === "structural-empty" && canCreateNode && !createNodeOpen ? (
            <StartStackClearOfWorkCard>
              <SilentSuspense>
                <MapStartSurface
                  // A folder opened next starts at its own state.
                  key={placeRoot}
                  vault={vault}
                  placeRoot={placeRoot}
                  firstMapRun={firstMapRun}
                  agentOpeningRequest={agentOpeningRequest}
                  agentRuntime={agentRuntime}
                  agentRuntimesPending={agentRuntimesPending}
                  orchestration={topologyAgentOrchestration}
                  inAppTurnRunning={inAppTurnRunning}
                  onCreateByHand={() => openCreateNodeWithKind("project")}
                  onChooseFolder={requestVaultOpen}
                />
              </SilentSuspense>
            </StartStackClearOfWorkCard>
          ) : topologyOverlayState.kind === "filter-sparse" ? (
            <TopologyNoMatchesState
              onClearFilters={clearTopologyFilters}
              variant="sparse"
            />
          ) : null}
          {/* The talk panel lies over the map, so the canvas reaches under it and never changes size. */}
          {topologyRenderState.renderCanvas && mapMountTaskReady ? <div className="absolute inset-y-0 left-0 right-[calc(-1*var(--agent-dock-reach,0px))]"><TopologyMapRenderer {...props} flatKeySlot={flatKeySlot} /></div> : null}
        </div>
        {/* A plain element: `jsx` was styled-jsx's mark, which the Vite build does not read, so React reported it as an attribute. Keyframe names were global there too. */}
        <style>{`
                @keyframes topologyFade {
                  from { opacity: 0.5; }
                  to { opacity: 1; }
                }
              `}</style>
        <SilentSuspense>
          <HubRail
            projects={renderProjects}
            selectedSlug={canvasSelectedSlug}
            onSelect={(slug) => handleSelect(slug)}
            suppressed={!leftPanelCollapsed && !drawerOpen}
          />
        </SilentSuspense>
        <Surface
          open={localGraphStack.length > 0}
          origin="top center"
          className="pointer-events-auto absolute left-1/2 top-[96px] z-30 flex max-w-[70vw] -translate-x-1/2 items-center gap-2 rounded-full border border-[color:var(--color-indigo-line-a32)] bg-[color:var(--color-panel)] px-3 py-1.5 shadow-[var(--shadow-elevation-1)]"
        >
          <span className="font-mono text-label uppercase tracking-[var(--tracking-caps-16)] text-[color:var(--color-text-quaternary)]">
            Local
          </span>
          <button
            type="button"
            onClick={() => setLocalGraphStack([])}
            className={controlClass({
              shape: "link",
              size: "md",
              className:
                "touch-hit-expand font-mono uppercase tracking-[var(--tracking-caps-12)] hover:text-[color:var(--color-text-primary)]",
            })}
          >
            Root
          </button>
          {heldLocalGraphStack.map((slug, index) => (
            <span key={slug} className="flex items-center gap-2">
              <span className="text-[color:var(--color-text-quaternary)]">▸</span>
              <button
                type="button"
                onClick={() =>
                  setLocalGraphStack((stack) => stack.slice(0, index + 1))
                }
                className={controlClass({
                  shape: "link",
                  size: "lg",
                  truncate: true,
                  active: index === heldLocalGraphStack.length - 1,
                  className: "touch-hit-expand hover:text-[color:var(--color-text-primary)]",
                })}
                title={slug}
              >
                {slug}
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={() => setLocalGraphStack((stack) => stack.slice(0, -1))}
            className={controlClass({
              shape: "pill",
              size: "sm",
              className:
                "ml-2 font-mono uppercase tracking-[var(--tracking-caps-14)] hover:bg-[color:var(--color-overlay-2)]",
            })}
          >
            Esc
          </button>
        </Surface>

        {topologyVisibleCount !== null && topologyVisibleCount < localGraphProjects.length ? (
          <div data-toast-wall="bottom" className="pointer-events-none absolute bottom-6 z-10 rounded-chip border border-[color:var(--color-indigo-line-a32)] bg-[color:var(--color-panel)] px-3 py-1.5 font-mono text-label uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-indigo-line-a90)] left-[228px] xl:left-[236px]">
            filter · {topologyVisibleCount} / {localGraphProjects.length}
          </div>
        ) : null}

        {topologyOverlayState.kind === "filter-empty" ? (
          <TopologyNoMatchesState onClearFilters={clearTopologyFilters} />
        ) : null}

        {/* The bottom row: the legend with the coverage fact at the left inset, the camera group
           with its scope at the right, on the corner the rail shares
           (`--topology-relation-legend-inset`). Below `md` only the camera group rises over the tab bar. */}
        <MapLegendRow
          keySlotRef={setFlatKeySlot}
          pending={(topologyRenderState.renderCanvas && !mapMountTaskReady) || mapAnalysis === undefined}
          // A lens keys what it draws in its own panel, and the workarounds' strip stands above this row.
          folded={props.lensMarks != null || props.outsideOnMap != null}
          besidePanel={rightPanelOpen}
          onCoverageShownChange={onCoverageShownChange}
          coverage={mapAnalysis && hasCoverageFact(mapAnalysis)
            ? <MapCoverageFact model={mapAnalysis} onMapTheRest={openVaultAgent} />
            : null}
          // A toast stands above this line (`src/shared/ui/toast/toast-walls.ts`).
          className={cn(
            "absolute z-20 bottom-[var(--topology-relation-legend-bottom-inset)] left-[var(--topology-relation-legend-inset)] right-[var(--topology-relation-legend-inset)]",
          )}
          camera={(
            <div data-testid="map-camera-line" data-toast-wall="bottom" data-map-name-obstacle="" className="flex items-center gap-3 whitespace-nowrap">
              {/* The frame meter is ambient, so it steps aside while the datasheet or a right dock is open. */}
              <div
                ref={readoutStackRef}
                data-testid="topology-readout-stack"
                className={cn(
                  "transition-opacity duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none",
                  readoutStepsAside ? "opacity-0" : "opacity-100",
                )}
                aria-hidden={readoutStepsAside ? true : undefined}
              >
                <FrameMeter />
              </div>
              {cameraGroupShown ? (
                <SilentSuspense>
                  <MapCameraGroup
                    className={railMotion}
                    inert={railRecedes}
                    scope={readoutStepsAside ? undefined : (
                      <TopologyScopeReadout
                        total={topologyRenderState.renderCanvas && mapMountTaskReady && vault.restoreAttempted && !vault.partialTotal ? ontologyMapGraph.nodes.length : null}
                        members={scopeConceptCount}
                        readCensus={readCensus}
                      />
                    )}
                    onFitView={topologyOverlayState.kind === "structural-empty" ? undefined : () => {
                      if (neural) handleClose();
                      // Fit is the way back to the whole map, and the next launch opens there too.
                      if (placeRoot) noteLastPlaceCamera(placeRoot, hexBoard ? "hex" : neural ? "neural" : "flat", null, true);
                      setFitViewToken((t) => t + 1);
                    }}
                    onOpenShortcuts={() => setShortcutsOpen(true)}
                  />
                </SilentSuspense>
              ) : null}
            </div>
          )}
        />

        <RecentChangesNeedsVaultDialog
          open={recentNeedsVaultOpen}
          onClose={() => setRecentNeedsVaultOpen(false)}
          onOpenVault={requestVaultOpen}
        />

        <RecentChangesNeedsVaultDialog
          open={needsVaultReason !== null}
          copyKey={needsVaultReason ?? "createNeedsVault"}
          onClose={() => setNeedsVaultReason(null)}
          onOpenVault={requestVaultOpen}
        />

      </>
    </div>
  </>);
}

function StartStackClearOfWorkCard({ children }: { children: React.ReactNode }) {
  const layerRef = useRef<HTMLDivElement>(null);
  const stackOf = useCallback(() => layerRef.current?.querySelector<HTMLElement>('[role="status"]') ?? null, []);
  const liftPx = useLiftClearOfWorkCard(stackOf);
  return (
    <div
      ref={layerRef}
      data-testid="map-start-stack-layer"
      data-lift-px={liftPx}
      className={cn(
        "pointer-events-none absolute inset-0 z-20 transition-[translate] duration-[var(--motion-slow)] ease-[var(--motion-ease)]",
        "[&_[data-map-start-art]]:transition-opacity [&_[data-map-start-art]]:duration-[var(--motion-slow)] [&_[data-map-start-art]]:ease-[var(--motion-ease)]",
        // Risen, the art would run under the map's toolbar; the card it sits above keeps the meaning.
        liftPx > 0 && "[&_[data-map-start-art]]:opacity-0",
      )}
      style={liftPx > 0 ? { translate: `0 ${-liftPx}px` } : undefined}
    >
      {children}
    </div>
  );
}
