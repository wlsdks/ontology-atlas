import { useDocumentDraftScope } from "@/entities/vault-session";
import type { TalkDoors } from "@/widgets/agent-talk-panel";
import type { useTopologyAuthoring } from "../authoring/use-topology-authoring";
import type { useTopologyCanvasFocus } from "../use-topology-canvas-focus";
import type { useTopologyIndexPresentation } from "../index-panel/use-topology-index-presentation";
import type { useTopologyVaultReadModel } from "../use-topology-vault-read-model";

import { docsVaultAddress } from "@/entities/docs-vault";
import { topologyMeaningEditorNodeAddress, buildConnections, buildTopologyReturnMarker, resolveNodeAgentTarget, resolveNodeDocument } from "@/entities/knowledge-graph";
import { resolveNodeVaultRef } from "../../lib/authoring/topology-node-edit";
import { useHeldValue } from "@/shared/lib/render-timing/use-presence";
import { useViewportBelow } from "@/shared/lib/use-viewport-below";
import { buildConnectionGroups, buildEvidenceDocumentRows, formatNodeHandoffText, readDomainUsage, type DialModel } from "@/widgets/ontology-map";
import { useCallback, useLayoutEffect, useMemo, useState } from "react";
import { isSearchLaneCrowded, SEARCH_LANE_CROWDED_BELOW_PX } from "./search-lane-density";
import { selectTopologyPathRouteState } from "../route-state/url-state";
import { useConceptPanelFitsBesideTalk } from "./use-concept-panel-fits-beside-talk";
import { useFullDetailModel } from "./use-full-detail-model";
import { useRetainedDatasheetModel } from "./use-retained-datasheet-model";
import type { NodeDatasheetDerivation } from "./use-node-datasheet-model";

interface Options {
  setExpandAllActive: React.Dispatch<React.SetStateAction<boolean>>;
  setRouteState: (updater: Partial<import("@/views/home/model/route-state/url-state").HomeRouteState> | ((current: import("@/views/home/model/route-state/url-state").HomeRouteState) => import("@/views/home/model/route-state/url-state").HomeRouteState), options?: import("@/views/home/model/route-state/use-home-route-state").HomeRouteStateUpdateOptions | undefined) => void;
  nodeFocus: import("@/views/home/lib/inspector/topology-node-focus").TopologyNodeFocusModel | null;
  datasheetModel: NodeDatasheetDerivation["datasheetModel"];
  conceptIndex: import("@/views/home/lib/index-panel/concept-index-view").ConceptIndexView | null;
  mapModel: DialModel | null;
  analysisMode: import("@/views/home/model/route-state/url-state").TopologyAnalysisMode;
  selectedSlug: string | null;
  topologyIndexPresentation: Pick<ReturnType<typeof useTopologyIndexPresentation>, "agentDockRequestedOpen" | "renderedIndexState">;
  homeWorkbenchController: Pick<TalkDoors, "talkDockFrameOpen">;
  /** The width the talk's panel takes while it is open. */
  talkWidthPx: number;
  topologyAuthoring: Pick<
    ReturnType<typeof useTopologyAuthoring>,
    | "nodeBody"
    | "nodeEditTarget"
    | "saveNodeExplanation"
    | "meaningEditorState"
    | "meaningEditorSource"
    | "createNodeOpen"
    | "edgePanelOpen"
  >;
  topologyVaultReadModel: Pick<ReturnType<typeof useTopologyVaultReadModel>, "ontologyInsight" | "handoffSource" | "selectedOntologyNode" | "changedSlugs" | "vault" | "documentLost" | "documentGone">;
  topologyCanvasFocus: Pick<
    ReturnType<typeof useTopologyCanvasFocus>,
    | "interactionSelectedSlugRef"
    | "setFullDetailSlug"
    | "setSelectedRelationActive"
    | "contextMenuNode"
    | "fullDetailOpen"
    | "fullDetailSlug"
    | "selectedRelationActive"
    | "nodePopoverDismissed"
    | "detailKeyboardTargetRef"
    | "detailCloseButtonRef"
  >;
}
export function useTopologyInspectorState({
  setExpandAllActive, setRouteState, nodeFocus, datasheetModel, conceptIndex, mapModel, analysisMode, selectedSlug,
  topologyCanvasFocus, topologyVaultReadModel, topologyAuthoring, homeWorkbenchController,
  topologyIndexPresentation, talkWidthPx
}: Options) {
  const {
    interactionSelectedSlugRef, setFullDetailSlug, setSelectedRelationActive, contextMenuNode, fullDetailOpen,
    fullDetailSlug, selectedRelationActive, nodePopoverDismissed, detailKeyboardTargetRef,
    detailCloseButtonRef
  } = topologyCanvasFocus;
  const { ontologyInsight, handoffSource, selectedOntologyNode, changedSlugs, vault, documentLost, documentGone } = topologyVaultReadModel;
  const { nodeBody, nodeEditTarget, saveNodeExplanation, meaningEditorState, meaningEditorSource, createNodeOpen, edgePanelOpen } = topologyAuthoring;
  const yieldsToTalk = !useConceptPanelFitsBesideTalk(talkWidthPx) && homeWorkbenchController.talkDockFrameOpen;
  const { agentDockRequestedOpen, renderedIndexState } = topologyIndexPresentation;

  const handleSetPathSource = useCallback(
    (slug: string) => {
      setExpandAllActive(false);
      interactionSelectedSlugRef.current = null;
      setFullDetailSlug(null);
      setSelectedRelationActive(false);
      setRouteState((current) =>
        selectTopologyPathRouteState(current, {
          sourceSlug: slug,
          targetSlug: null,
        }),
      );
    },
    [setExpandAllActive, interactionSelectedSlugRef, setFullDetailSlug, setSelectedRelationActive, setRouteState],
  );
  // Built like `datasheetModel` but for the right-clicked node, which need not be selected.
  // `domainTitle: null` skips the drawer model; the payload degrades to `domain: -`.
  const contextMenuModel = useMemo(() => {
    if (!contextMenuNode || !ontologyInsight) return null;
    const node = ontologyInsight.nodes.find((n) => n.id === contextMenuNode.slug);
    if (!node) return null;
    const sourceSlug = node.evidenceIds[0] ?? null;
    // Without an evidence list the label changes instead of dropping the link.
    const { ownSlug, mentionedInSlug } = resolveNodeDocument(node);
    const agentTarget = resolveNodeAgentTarget(node);
    const slug = agentTarget.ref ?? sourceSlug ?? node.id;
    const connections = buildConnections(node.id, ontologyInsight.nodes, ontologyInsight.edges);
    const groups = buildConnectionGroups(connections);
    const evidenceRows = buildEvidenceDocumentRows(node.evidenceIds);
    const handoffText = formatNodeHandoffText({
      source: handoffSource,
      slug,
      documented: agentTarget.documented,
      kind: node.kind,
      domainTitle: null,
      contains: groups.contains.total,
      usedBy: groups.usedBy.total,
      dependsOn: groups.dependsOn.total,
      belongsTo: groups.belongsTo.total,
      related: groups.related.total,
      evidence: evidenceRows.length,
      containsNames: groups.contains.rows.map((connection) => connection.title),
      usedByNames: groups.usedBy.rows.map((connection) => connection.title),
      dependsNames: groups.dependsOn.rows.map((connection) => connection.title),
      belongsToNames: groups.belongsTo.rows.map((connection) => connection.title),
      relatedNames: groups.related.rows.map((connection) => connection.title),
      domainUsage: mapModel && node.kind === "domain" ? readDomainUsage(mapModel, node.id) : null,
    });
    return {
      nodeId: node.id,
      title: node.display ?? node.title,
      kind: node.kind,
      slug,
      /** What a concept added inside it names as its place. */
      ref: resolveNodeVaultRef(node),
      holdsConcepts: groups.contains.total > 0,
      documentAddress: ownSlug
        ? docsVaultAddress({ slug: ownSlug, via: buildTopologyReturnMarker(node.id) })
        : null,
      mentionDocumentAddress: mentionedInSlug
        ? docsVaultAddress({
          slug: mentionedInSlug,
          via: buildTopologyReturnMarker(node.id),
        })
        : null,
      meaningEditAddress: agentTarget.documented ? topologyMeaningEditorNodeAddress(node.id) : null,
      handoffText,
    };
  }, [contextMenuNode, handoffSource, ontologyInsight, mapModel]);
  // Held through the exit window, or it closes as an empty menu. Keyed by slug and position.
  const contextMenuKey = contextMenuNode
    ? `${contextMenuNode.slug}@${contextMenuNode.x},${contextMenuNode.y}`
    : null;
  const heldContextMenu = useHeldValue(
    contextMenuNode && contextMenuModel
      ? { anchor: { x: contextMenuNode.x, y: contextMenuNode.y }, model: contextMenuModel }
      : null,
    contextMenuKey,
  );

  const fullDetailModel = useFullDetailModel({
    open: fullDetailOpen,
    nodeFocus,
    selectedOntologyNode,
    insight: ontologyInsight,
    conceptIndex,
    changedSlugs,
    nodeBody,
    nodeEditTarget,
    vaultScope: useDocumentDraftScope(),
    documentLost,
    documentGone,
    bodyWritable: vault.manifest !== null && !vault.example,
    onSaveExplanation: saveNodeExplanation,
    datasheet: datasheetModel,
  });
  // The model turns null on close, so the exit window holds it. Keyed by slug: an unkeyed
  // per-render `useMemo` value crashes the map with React #301.
  const heldFullDetailModel = useHeldValue(fullDetailModel, fullDetailSlug);
  // Full detail is a dialog over the dimmed map, so the selection and its panel stay beneath it and
  // its opener is still there to take focus back.
  const selectedNodeFocusActive =
    Boolean(
      selectedOntologyNode &&
      ontologyInsight &&
      nodeFocus &&
      analysisMode !== "path",
    );
  const meaningEditorOpen = Boolean(
    meaningEditorState &&
    meaningEditorSource &&
    meaningEditorState.sourceId === meaningEditorSource.id &&
    selectedNodeFocusActive &&
    !selectedRelationActive &&
    !createNodeOpen &&
    !nodePopoverDismissed,
  );
  const nodePopoverVisible =
    selectedNodeFocusActive &&
    !yieldsToTalk &&
    !selectedRelationActive &&
    !createNodeOpen &&
    !nodePopoverDismissed;
  // The panel owns its exit window (`<Surface>` in `OntologyMapDetailPanel`); this only takes the
  // positioner down on its `onExited`. The helper holds the last snapshot while `datasheetModel`
  // is null; another node never inherits it.
  const panelOpen = nodePopoverVisible && Boolean(datasheetModel) && !meaningEditorOpen;
  const [nodePanelMounted, setNodePanelMounted] = useState(false);
  // Set during render: an effect would drop the positioner on the first open frame.
  if ((panelOpen || meaningEditorOpen) && !nodePanelMounted) setNodePanelMounted(true);
  const panelDatasheetModel = useRetainedDatasheetModel(
    datasheetModel,
    selectedOntologyNode?.id ?? null,
  );
  useLayoutEffect(() => {
    if (!panelOpen || detailKeyboardTargetRef.current !== panelDatasheetModel?.nodeId) return;
    // Related-node navigation replaces the inspector; keep focus on its stable close control.
    const close = detailCloseButtonRef.current;
    if (close) {
      close.focus({ preventScroll: true });
      detailKeyboardTargetRef.current = null;
    }
  }, [detailCloseButtonRef, detailKeyboardTargetRef, panelDatasheetModel?.nodeId, panelOpen]);
  // A dismissed panel leaves the selection but frees the rail, so the tiles come back.
  const selectedNodeOwnsRightRail =
    selectedNodeFocusActive && !nodePopoverDismissed && !yieldsToTalk;
  // The connection card stands where the node inspector does, beside an open dock too, so the
  // right-rail tiles and activity chip step aside.
  const selectedEdgeOwnsRightRail = edgePanelOpen;
  const inspectorOwnsRightRail = selectedNodeOwnsRightRail || selectedEdgeOwnsRightRail;
  const topologyUtilityChromeState = selectedRelationActive
    ? "collapsed-active-relation"
    : inspectorOwnsRightRail
      ? "selected-node-inspector"
      : selectedSlug
        ? "compact-focus"
        : "visible";
  const topologyUtilityChromeCompact = agentDockRequestedOpen;
  const searchLaneCrowded = isSearchLaneCrowded({
    viewportBelowCrowdedWidth: useViewportBelow(SEARCH_LANE_CROWDED_BELOW_PX),
    indexExpanded: renderedIndexState === "expanded",
  });
  // Raised only while the activity inbox is open: the lane's `z-20` context traps the inbox under
  // later tiles, and a permanent raise pokes through the scrim (`--z-map-scrim`, 25).
  const [activityInboxOpen, setActivityInboxOpen] = useState(false);
  const topologyUtilityLaneSuppressionContract = selectedRelationActive
    ? "selected-relation-inspector-owns-right-rail"
    : inspectorOwnsRightRail
      ? "selected-node-inspector-owns-right-rail"
      : undefined;
  return {
    panelDatasheetModel, nodePopoverVisible, topologyUtilityChromeState, topologyUtilityChromeCompact,
    topologyUtilityLaneSuppressionContract, searchLaneCrowded, selectedNodeFocusActive, nodePanelMounted,
    inspectorOwnsRightRail, activityInboxOpen, selectedEdgeOwnsRightRail, setActivityInboxOpen,
    panelOpen, meaningEditorOpen, setNodePanelMounted, heldContextMenu,
    contextMenuModel, handleSetPathSource, heldFullDetailModel, fullDetailModel
  } as const;
}
