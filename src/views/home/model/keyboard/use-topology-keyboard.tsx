import type { useTopologyAgentOrchestration } from "../agent/use-topology-agent-orchestration";
import type { useTopologyAuthoring } from "../authoring/use-topology-authoring";
import type { useTopologyCanvasFocus } from "../use-topology-canvas-focus";
import type { useTopologyExplorationLenses } from "../map-canvas/use-topology-exploration-lenses";
import type { useTopologyGraphProjection } from "../map-canvas/use-topology-graph-projection";
import type { useTopologyNavigationActions } from "../use-topology-navigation-actions";
import type { useTopologyRouteControls } from "../route-state/use-topology-route-controls";
import type { useHomeWorkbenchController } from "../use-home-workbench-controller";

import { type ProjectImpactMode } from "@/entities/project";
import { useFirstRunNoFolderSettled } from "@/features/first-run-starter";
import { useClaimShellKey } from "@/shared/lib/keyboard/shell-key-claims";
import { useTypingShortcuts } from "@/shared/lib/keyboard/use-typing-shortcut";
import { useScreenEscape } from "@/shared/lib/overlays/escape-layers";
import { useCallback } from "react";
import { shouldSuppressGlobalShortcuts } from "../../lib/keyboard/blocking-surface";
import { resolveTopologyEscLadderAction } from "../../lib/keyboard/topology-esc-ladder";
import { handEditOnItsWay } from "@/features/manual-write-undo";
import { leavePathRouteState } from "../route-state/url-state";
import { useFocusReturnOnClose } from "./use-focus-return-on-close";

const CANVAS_RETURN = ["ontology-map-canvas"] as const;
const FULL_DETAIL_RETURN = ["map-detail-panel-open-full-detail", "ontology-map-canvas"] as const;

interface Options {
  setOntologySearchOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setShortcutsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setDocsDrawerOpen: React.Dispatch<React.SetStateAction<boolean>>;
  analysisMode: import("@/views/home/model/route-state/url-state").TopologyAnalysisMode;
  localGraphRoot: string | null;
  setLocalGraphStack: React.Dispatch<React.SetStateAction<string[]>>;
  setRouteState: (updater: Partial<import("@/views/home/model/route-state/url-state").HomeRouteState> | ((current: import("@/views/home/model/route-state/url-state").HomeRouteState) => import("@/views/home/model/route-state/url-state").HomeRouteState), options?: import("@/views/home/model/route-state/use-home-route-state").HomeRouteStateUpdateOptions | undefined) => void;
  noFolderSettled: ReturnType<typeof useFirstRunNoFolderSettled>;
  requestVaultOpen: () => void;
  toggleTalk: () => void;
  topologyAgentOrchestration: Pick<ReturnType<typeof useTopologyAgentOrchestration>, "agentDockOpen" | "closeVaultAgent">;
  homeWorkbenchController: Pick<ReturnType<typeof useHomeWorkbenchController>, "acpDockFrameOpenRef">;
  topologyExplorationLenses: Pick<ReturnType<typeof useTopologyExplorationLenses>, "routedConstellation" | "setActiveConstellation">;
  topologyRouteControls: Pick<ReturnType<typeof useTopologyRouteControls>, "handleExitRealm">;
  topologyCanvasFocus: Pick<
    ReturnType<typeof useTopologyCanvasFocus>,
    | "fullDetailOpen"
    | "selectedRelationActive"
    | "setSelectedRelationActive"
  >;
  topologyAuthoring: Pick<
    ReturnType<typeof useTopologyAuthoring>,
    | "selectedEdge"
    | "createNodeOpen"
    | "acpTurnActivityFrame"
    | "canCreateNode"
    | "undoLastManualWrite"
  >;
  topologyNavigationActions: Pick<ReturnType<typeof useTopologyNavigationActions>, "handleClose" | "handleSelect" | "closeRelation">;
  topologyGraphProjection: Pick<ReturnType<typeof useTopologyGraphProjection>, "ontologyMapGraph" | "canvasSelectedSlug" | "resolvedRealmSlug">;
}
export function useTopologyKeyboard({
  setOntologySearchOpen, setShortcutsOpen, setDocsDrawerOpen,
  analysisMode, localGraphRoot, setLocalGraphStack, setRouteState, noFolderSettled, requestVaultOpen,
  topologyGraphProjection, topologyNavigationActions, topologyAuthoring, topologyCanvasFocus,
  topologyRouteControls, topologyExplorationLenses, topologyAgentOrchestration, toggleTalk,
  homeWorkbenchController
}: Options) {
  const { canvasSelectedSlug, resolvedRealmSlug } = topologyGraphProjection;
  const { handleClose, closeRelation } = topologyNavigationActions;
  const { selectedEdge, createNodeOpen, acpTurnActivityFrame, canCreateNode, undoLastManualWrite } = topologyAuthoring;
  const {
    fullDetailOpen, selectedRelationActive, setSelectedRelationActive
  } = topologyCanvasFocus;
  const { handleExitRealm } = topologyRouteControls;
  const { routedConstellation, setActiveConstellation } = topologyExplorationLenses;
  const { agentDockOpen, closeVaultAgent } = topologyAgentOrchestration;
  const { acpDockFrameOpenRef } = homeWorkbenchController;


  // The map's own states, one a press in `resolveTopologyEscLadderAction` order
  // (`docs/features/keyboard.md`). Whatever is open over the map has answered before this hears it.
  useScreenEscape(true, (event) => {
    // An Escape inside the chat panel is not the map's: cancelling an IME composition there must
    // not clear the map selection behind it. The panel closes its own things.
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest('[data-testid="acp-chat-panel"], [data-testid="vault-agent-panel"]')
    ) {
      return false;
    }
    const action = resolveTopologyEscLadderAction({
      workbenchOpen: acpDockFrameOpenRef.current,
      realmActive: resolvedRealmSlug !== null,
      selectedEdgeActive: selectedEdge !== null,
      selectedRelationActive,
      pathActive: analysisMode === "path",
      hasSelection: canvasSelectedSlug != null,
      hasLocalGraphRoot: localGraphRoot !== null,
    });
    switch (action) {
      case "close-workbench":
        closeVaultAgent();
        break;
      case "close-realm":
        handleExitRealm();
        break;
      case "close-edge-popover":
        closeRelation();
        break;
      case "close-relation-lens":
        setSelectedRelationActive(false);
        break;
      case "close-path":
        setRouteState(leavePathRouteState);
        break;
      case "deselect":
        handleClose();
        break;
      case "pop-local-graph":
        setLocalGraphStack((stack) => stack.slice(0, -1));
        break;
      case "none":
        if (!routedConstellation) return false;
        setActiveConstellation(null);
        setRouteState({ constellationIntent: null });
        break;
    }
    return true;
  });

  useFocusReturnOnClose(createNodeOpen, CANVAS_RETURN);
  useFocusReturnOnClose(fullDetailOpen, FULL_DETAIL_RETURN);

  const handleSelectImpactMode = useCallback(
    (nextMode: ProjectImpactMode) => {
      setRouteState((current) => ({
        ...current,
        impactMode: nextMode,
      }));
    },
    [setRouteState],
  );

  // `blocked`: the agent stopped and the permission card waits.
  const agentAwaitingDecision = acpTurnActivityFrame?.activity.state === "blocked";
  // One predicate (`blocking-surface`) silences global shortcuts while a blocking surface is open.
  const shortcutsSuppressed = shouldSuppressGlobalShortcuts({ createNodeOpen, agentAwaitingDecision });

  // The map answers ⌘K and `?` itself (`shell-key-claims.ts`), so both join the Esc order and
  // suppression.
  useClaimShellKey("search");
  useClaimShellKey("shortcuts");

  useTypingShortcuts([
    {
      combo: { key: "k", meta: true },
      inFields: true,
      onFire: () => {
        // The create card keeps its words while the search stands over it.
        if (agentAwaitingDecision) return;
        setOntologySearchOpen((v) => !v);
      },
    },
    {
      combo: { key: "j", meta: true },
      inFields: true,
      onFire: () => {
        // The panel takes the create card's place, and the words in it.
        if (!createNodeOpen) toggleTalk();
      },
    },
    {
      combo: { key: "?" },
      onFire: () => {
        if (shortcutsSuppressed) return;
        setShortcutsOpen((v) => !v);
      },
    },
    {
      combo: { key: "d" },
      onFire: () => {
        if (shortcutsSuppressed) return;
        // With the agent dock open, D would cover the conversation with the full-width documents
        // drawer;
        // the dock is not modal, so only this shortcut goes quiet.
        if (agentDockOpen) return;
        setDocsDrawerOpen((v) => !v);
      },
    },
    {
      combo: { key: "n" },
      onFire: () => {
        if (shortcutsSuppressed || !canCreateNode) return;
        setRouteState((current) => ({ ...current, createNodeIntent: true }), { replace: true });
      },
    },
    {
      combo: { key: "z", meta: true, withoutShift: true },
      onFire: () => {
        // An edit on its way still has its form open, and this press is about that edit.
        if (shortcutsSuppressed && !handEditOnItsWay()) return;
        undoLastManualWrite();
      },
    },
    {
      // ⌘O switches from the sample to the user's folder; the first-run hint and the top pill
      // point here.
      // With a real vault the gate is off.
      combo: { key: "o", meta: true },
      onFire: () => {
        if (shortcutsSuppressed) return;
        if (!noFolderSettled) return;
        requestVaultOpen();
      },
    },
  ]);
  return { handleSelectImpactMode } as const;
}
