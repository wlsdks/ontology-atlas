import type { useAcpRuntimeController } from "./agent/use-acp-runtime-controller";
import type { useTopologyAgentOrchestration } from "./agent/use-topology-agent-orchestration";
import type { useTopologyAuthoring } from "./authoring/use-topology-authoring";
import type { useTopologyCanvasFocus } from "./use-topology-canvas-focus";
import type { useTopologyGraphProjection } from "./map-canvas/use-topology-graph-projection";
import type { useTopologyIndexPresentation } from "./index-panel/use-topology-index-presentation";
import type { useTopologyInspectorState } from "./inspector/use-topology-inspector-state";
import type { useTopologyPreferences } from "./use-topology-preferences";
import type { useTopologySourceReadiness } from "./project-source/use-topology-source-readiness";

import type { ChatSuggestion } from "@/features/acp-session";
import { type AcpMapIntent } from "@/widgets/acp-chat-panel";
import { useCallback, useMemo } from "react";
import { useLatestRef } from "@/shared/lib/use-latest-ref";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { restoreTopologyFocusAfterDatasheetClose, rowHoldingSelection } from "../lib/keyboard/topology-focus-return";
import { resolveTopologyNodeClickRouteState } from "./route-state/url-state";

interface Options {
  setExpandAllActive: React.Dispatch<React.SetStateAction<boolean>>;
  setRouteState: (updater: Partial<import("@/views/home/model/route-state/url-state").HomeRouteState> | ((current: import("@/views/home/model/route-state/url-state").HomeRouteState) => import("@/views/home/model/route-state/url-state").HomeRouteState), options?: import("@/views/home/model/route-state/use-home-route-state").HomeRouteStateUpdateOptions | undefined) => void;
  topologyInspectorState: Pick<ReturnType<typeof useTopologyInspectorState>, "panelDatasheetModel">;
  topologyAgentOrchestration: Pick<ReturnType<typeof useTopologyAgentOrchestration>, "closeVaultAgent">;
  topologySourceReadiness: Pick<ReturnType<typeof useTopologySourceReadiness>, "unboundProjectSource">;
  topologyIndexPresentation: Pick<ReturnType<typeof useTopologyIndexPresentation>, "beginExpandedIndexSelection">;
  topologyGraphProjection: Pick<ReturnType<typeof useTopologyGraphProjection>, "projectBySlug">;
  topologyAuthoring: Pick<ReturnType<typeof useTopologyAuthoring>, "setHoverEdge" | "setMeaningEditorState" | "setSelectedEdge" | "selectedEdge">;
  topologyPreferences: Pick<ReturnType<typeof useTopologyPreferences>, "neural">;
  topologyCanvasFocus: Pick<
    ReturnType<typeof useTopologyCanvasFocus>,
    | "interactionSelectedSlugRef"
    | "setFullDetailSlug"
    | "setSelectedRelationActive"
    | "setNodePopoverDismissed"
    | "chatNodeIndex"
  >;
  acpRuntimeController: Pick<ReturnType<typeof useAcpRuntimeController>, "acpPresentationVisibleRef">;
}

type SelectOptions = { preserveImpact?:boolean;keepIndexOpen?:boolean;exitPath?:boolean | 'when-complete' };
type SelectionContext = {
  interactionSelectedSlugRef: Options['topologyCanvasFocus']['interactionSelectedSlugRef'];
  setExpandAllActive:Options['setExpandAllActive'];
  setHoverEdge:Options['topologyAuthoring']['setHoverEdge'];
  setSelectedEdge:Options['topologyAuthoring']['setSelectedEdge'];
  setFullDetailSlug:Options['topologyCanvasFocus']['setFullDetailSlug'];
  setSelectedRelationActive:Options['topologyCanvasFocus']['setSelectedRelationActive'];
  setNodePopoverDismissed:Options['topologyCanvasFocus']['setNodePopoverDismissed'];
  projectBySlug:Options['topologyGraphProjection']['projectBySlug'];
  setRouteState:Options['setRouteState'];
  beginExpandedIndexSelection:Options['topologyIndexPresentation']['beginExpandedIndexSelection'];
};
function selectFromCurrentContext(context:React.RefObject<SelectionContext>,slug:string,options?:SelectOptions) {
  const current=context.current;
  current.interactionSelectedSlugRef.current=slug;
  current.setExpandAllActive(false);
  current.setHoverEdge(null);
  current.setSelectedEdge(null);
  current.setFullDetailSlug(null);
  current.setSelectedRelationActive(false);
  current.setNodePopoverDismissed(false);
  const isHub=Boolean(current.projectBySlug.get(slug)?.isHub);
  current.setRouteState(route=>resolveTopologyNodeClickRouteState(
    (options?.exitPath === true || (options?.exitPath === 'when-complete' && route.pathSourceSlug !== null && route.pathTargetSlug !== null)) && route.analysisMode === 'path'
      ? { ...route, analysisMode: 'overview', pathSourceSlug: null, pathTargetSlug: null }
      : route,
    slug,{isHub,preserveImpact:options?.preserveImpact}
  ));
  if(options?.keepIndexOpen)current.beginExpandedIndexSelection();
}
export function useTopologyNavigationActions({
  setExpandAllActive, setRouteState, topologyCanvasFocus, topologyPreferences,
  topologyAuthoring, topologyGraphProjection, topologyIndexPresentation, topologySourceReadiness,
  topologyAgentOrchestration, topologyInspectorState, acpRuntimeController
}: Options) {
  const intent = useFocusIntent();
  const { interactionSelectedSlugRef, setFullDetailSlug, setSelectedRelationActive, setNodePopoverDismissed } = topologyCanvasFocus;
  const { neural } = topologyPreferences;
  const { setHoverEdge, setMeaningEditorState, setSelectedEdge, selectedEdge } = topologyAuthoring;
  const { projectBySlug } = topologyGraphProjection;
  const { beginExpandedIndexSelection } = topologyIndexPresentation;
  const { unboundProjectSource } = topologySourceReadiness;
  const { closeVaultAgent } = topologyAgentOrchestration;
  const { panelDatasheetModel } = topologyInspectorState;


  const selectionContext=useLatestRef({interactionSelectedSlugRef,setExpandAllActive,setHoverEdge,setSelectedEdge,
    setFullDetailSlug,setSelectedRelationActive,setNodePopoverDismissed,projectBySlug,setRouteState,beginExpandedIndexSelection});
  // Renderers may cache this callback across equally shaped folders. It resolves
  // only the current committed selection context, without pinning an old index.
  const handleSelect=useMemo(()=>selectFromCurrentContext.bind(null,selectionContext),[selectionContext]);

  const handleAcpMapIntent = useAcpMapIntent({
    chatNodeIndex: topologyCanvasFocus.chatNodeIndex, handleSelect,
    presentationVisibleRef: acpRuntimeController.acpPresentationVisibleRef, setExpandAllActive, setMeaningEditorState,
  });

  const handleChatSuggestionAction = useCallback((suggestion: ChatSuggestion): boolean => {
    if (suggestion.kind !== 'connectSource' || !unboundProjectSource) return false;
    // The installed app's folder picker connects code, not the agent: open the project datasheet
    // first.
    closeVaultAgent();
    handleSelect(unboundProjectSource.nodeId, { keepIndexOpen: true });
    return true;
  }, [closeVaultAgent, handleSelect, unboundProjectSource]);

  const handleClose = useCallback(() => {
    interactionSelectedSlugRef.current = null;
    setFullDetailSlug(null);
    setSelectedRelationActive(false);
    setRouteState((current) => ({
      ...current,
      selectedSlug: null,
      focusedHubSlug: null,
      impactMode: "none",
      meaningEditorIntent: false,
      meaningEditParam: null,
      // A background click, Esc or the popover's ✕ collapse the expansion: click selects, badge
      // expands, close collapses.
      analysisMode:
        current.analysisMode === "focus" ? "overview" : current.analysisMode,
    }));
  }, [interactionSelectedSlugRef, setFullDetailSlug, setSelectedRelationActive, setRouteState]);

  const openedFromId = selectedEdge?.openedFromId;
  const closeRelation = useCallback(() => {
    setSelectedEdge(null);
    if (openedFromId !== undefined) handleSelect(openedFromId);
  }, [handleSelect, openedFromId, setSelectedEdge]);

  const handleDatasheetClose = useCallback(() => {
    const focusReturnRows = [panelDatasheetModel?.nodeId ?? null, rowHoldingSelection()];
    // In Neural ✕ only folds the panel (the first Esc step, `nodePopoverDismissed`) and keeps the
    // selection; Neural has no expansion to collapse. Deselect is a background click or the second Esc.
    if (neural) {
      setNodePopoverDismissed(true);
    } else {
      handleClose();
    }
    intent.step(() => restoreTopologyFocusAfterDatasheetClose(focusReturnRows) !== null);
  }, [handleClose, intent, panelDatasheetModel?.nodeId, neural, setNodePopoverDismissed]);
  return { handleClose, handleSelect, closeRelation, handleDatasheetClose, handleChatSuggestionAction, handleAcpMapIntent } as const;
}

function useAcpMapIntent({
  chatNodeIndex, handleSelect, presentationVisibleRef, setExpandAllActive, setMeaningEditorState,
}: {
  chatNodeIndex: ReadonlyMap<string, string>;
  handleSelect: (slug: string) => void;
  presentationVisibleRef: { readonly current: boolean };
  setExpandAllActive: Options["setExpandAllActive"];
  setMeaningEditorState: Options["topologyAuthoring"]["setMeaningEditorState"];
}) {
  return useCallback(
    (intent: AcpMapIntent) => {
      // The agent's own reads never select; a scene the person steps to in the open presentation
      // does (docs/records/decisions/2026-12-02-agent-reads-select-nothing-736b0901-ca74-46e9-979c-f67d4c21cd73.md).
      if (!presentationVisibleRef.current || intent.kind !== "focus") return;
      const nodeId = chatNodeIndex.get(intent.slug);
      if (!nodeId) return;
      setMeaningEditorState(null);
      setExpandAllActive(false);
      handleSelect(nodeId);
    },
    [chatNodeIndex, handleSelect, presentationVisibleRef, setExpandAllActive, setMeaningEditorState],
  );
}
