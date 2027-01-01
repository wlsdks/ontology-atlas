import type { TalkRuntimes } from "@/widgets/agent-talk-panel";
import type { useTopologyAgentOrchestration } from "../../model/agent/use-topology-agent-orchestration";
import type { useTopologyAuthoring } from "../../model/authoring/use-topology-authoring";
import type { useTopologyCanvasFocus } from "../../model/use-topology-canvas-focus";
import type { useTopologyCreateIntent } from "../../model/authoring/use-topology-create-intent";
import type { useTopologyExplorationLenses } from "../../model/map-canvas/use-topology-exploration-lenses";
import type { useTopologyGraphProjection } from "../../model/map-canvas/use-topology-graph-projection";
import type { useTopologyInspectorState } from "../../model/inspector/use-topology-inspector-state";
import type { useTopologyKeyboard } from "../../model/keyboard/use-topology-keyboard";
import type { useTopologyNavigationActions } from "../../model/use-topology-navigation-actions";
import type { useTopologyPreferences } from "../../model/use-topology-preferences";
import type { useTopologyRouteControls } from "../../model/route-state/use-topology-route-controls";
import type { useTopologySourceActions } from "../../model/project-source/use-topology-source-actions";
import type { useTopologySourceReadiness } from "../../model/project-source/use-topology-source-readiness";
import type { useTopologyVaultReadModel } from "../../model/use-topology-vault-read-model";


import { docsVaultAddress, type VaultDoc } from "@/entities/docs-vault";
import { buildTopologyReturnMarker, type KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { MeaningEditorPanel } from "@/features/ontology-meaning-editor";
import { useMapEvidenceStates } from "@/features/vault-ontology";
import { Dialog, Surface, controlClass } from "@/shared/ui";
import { morphName, runMorph } from "@/shared/motion/shared-element";
import { type ConceptEditMode, OntologyMapClusterHoverCard, OntologyMapContextMenu, OntologyMapEdgeHoverCard, OntologyMapEdgePanel, holderOf } from "@/widgets/ontology-map";
import { ProjectDrawer } from "@/widgets/project-drawer";
import { CreateNodeForm } from "../create/CreateNodeForm";
import { conceptMenuGroups } from "./concept-menu-groups";
import { LeavingDetailPanel } from "./LeavingDetailPanel";
import { useTranslations } from "use-intl";
import { normalizeKindLabelKey } from "../../lib/inspector/topology-node-significance";
import { returnFocusIfDropped } from "../../lib/keyboard/topology-focus-return";
import { resolveNodeVaultRef } from "../../lib/authoring/topology-node-edit";
import { type ConceptReviewTarget, useConceptReview } from "../../model/inspector/use-node-datasheet-model";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MapFeatureAction } from "@/shared/lib/features/map-seat";
import { closeKeepingUnsavedText } from "@/shared/lib/navigation/unsaved-text";
import { useHeldValue } from "@/shared/lib/render-timing/use-presence";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { CodeReader } from "@/widgets/code-reader";
import { useWaitingQuestions } from "../../model/inspector/use-waiting-questions";
import { useConceptCodeLink } from "../../model/inspector/use-concept-code-link";
import { useCodeReaderEscape, useConceptCodeReader } from "../../model/inspector/use-concept-code-reader";
import { useConceptWaysOut } from "../../model/inspector/use-concept-ways-out";
import { READER_GAP_PX, useCodeReaderPlacement } from "../../model/inspector/use-code-reader-placement";
import type { CodeReaderRoom } from "../../model/inspector/use-code-reader-room";

const CODE_ROW_SELECTOR = '[data-testid="map-detail-panel-code"]';

const FULL_DETAIL_TITLE_ID = "topology-full-detail-title";

interface TopologyInspectorSurfacesProps {
  /** A listed feature's panel stands where the concept's own would. */
  featurePanelOpen?: boolean;
  featureActions?: readonly MapFeatureAction[];
  projectsError: string | null;
  heldProjectsError: string | null;
  renderProjects: import("@/entities/project/model/project").Project[];
  impactMode: import("@/entities/project/model/insights").ProjectImpactMode;
  tEditProvenance: ReturnType<typeof useTranslations<"editProvenance">>;
  tSummaryFreshness: ReturnType<typeof useTranslations<"summaryFreshness">>;
  topologyRouteControls: Pick<ReturnType<typeof useTopologyRouteControls>, "handleEnterRealm">;
  agentRuntimeController: Pick<TalkRuntimes, "talkPresentationVisible">;
  topologyAgentOrchestration: Pick<ReturnType<typeof useTopologyAgentOrchestration>, "askAgentAboutSelectedNode">;
  topologyGraphProjection: Pick<ReturnType<typeof useTopologyGraphProjection>, "canvasSelectedGraphNode" | "resolvedRealmSlug">;
  topologySourceActions: Pick<
    ReturnType<typeof useTopologySourceActions>,
    | "projectSourceLabels"
    | "copyNodeHandoff"
    | "projectSourceErrorLabel"
    | "projectSourceProposal"
    | "handleProjectSourceConfirmProposal"
    | "projectSourceNextActionAvailable"
    | "handleProjectSourceAction"
  >;
  topologySourceReadiness: Pick<ReturnType<typeof useTopologySourceReadiness>, "projectSource">;
  topologyVaultReadModel: Pick<
    ReturnType<typeof useTopologyVaultReadModel>,
    | "summaryFreshness"
    | "summaryHistoryUnavailable"
    | "summaryHistoryCut"
    | "setNeedsVaultReason"
    | "selectedOntologyNode"
    | "gitVaultPath"
    | "vault"
    | "documentLost"
    | "ontologyInsight"
    | "placeRoot"
  >;
  topologyCanvasFocus: Pick<
    ReturnType<typeof useTopologyCanvasFocus>,
    | "nodePopoverPositionerRef"
    | "detailCloseButtonRef"
    | "detailKeyboardTargetRef"
    | "handleDatasheetHoverConnection"
    | "handleDatasheetHoverEvidence"
    | "setFullDetailSlug"
    | "contextMenuNode"
    | "closeContextMenu"
    | "FullDetailCard"
    | "fullDetailOpen"
  >;
  topologyInspectorState: Pick<
    ReturnType<typeof useTopologyInspectorState>,
    | "nodePanelMounted"
    | "panelDatasheetModel"
    | "panelOpen"
    | "meaningEditorOpen"
    | "setNodePanelMounted"
    | "heldContextMenu"
    | "contextMenuModel"
    | "handleSetPathSource"
    | "heldFullDetailModel"
    | "fullDetailModel"
  >;
  topologyNavigationActions: Pick<ReturnType<typeof useTopologyNavigationActions>, "handleClose" | "handleSelect" | "handleDatasheetClose" | "closeRelation">;
  topologyKeyboard: Pick<ReturnType<typeof useTopologyKeyboard>, "handleSelectImpactMode">;
  topologyAuthoring: Pick<
    ReturnType<typeof useTopologyAuthoring>,
    | "createNodeOpen"
    | "nodeEditTarget"
    | "setMeaningEditorState"
    | "meaningEditorSource"
    | "openMeaningEditor"
    | "canCreateNode"
    | "heldMeaningEditorState"
    | "meaningEditorCandidates"
    | "setMeaningPreview"
    | "applyMeaningEditor"
    | "closeMeaningEditor"
    | "meaningEditorRelations"
    | "hoverEdgeCardModel"
    | "selectedEdge"
    | "clusterHoverCardModel"
    | "heldEdgePanelModel"
    | "edgePanelOpen"
    | "setSelectedEdge"
    | "createNode"
    | "closeCreateNode"
    | "createNodePlaces"
    | "renameConcept"
    | "saveConceptDescription"
    | "saveCodePath"
    | "conceptUnwritten"
    | "unreadableDocument"
    | "deleteReferrers"
    | "deleteLeft"
    | "deleteConcept"
  >;
  topologyPreferences: Pick<ReturnType<typeof useTopologyPreferences>, "t" | "tKinds" | "audiencePlain" | "activeLocale">;
  topologyCreateIntent: Pick<ReturnType<typeof useTopologyCreateIntent>, "createNodeDefaults" | "openCreateNode" | "openSearch">;
  topologyExplorationLenses: Pick<ReturnType<typeof useTopologyExplorationLenses>, "drawerProject">;
  codeReaderRoom: CodeReaderRoom;
}

const NO_DOCS: readonly VaultDoc[] = [];
const NO_NODES: readonly KnowledgeGraphNode[] = [];

export function TopologyInspectorSurfaces({
  featurePanelOpen, featureActions,
  projectsError, heldProjectsError, renderProjects, impactMode, tEditProvenance, tSummaryFreshness,
  topologyPreferences, topologyAuthoring, topologyKeyboard, topologyNavigationActions,
  topologyInspectorState, topologyCanvasFocus, topologyVaultReadModel, topologySourceReadiness,
  topologySourceActions, topologyGraphProjection, topologyAgentOrchestration,
  agentRuntimeController, topologyRouteControls, topologyExplorationLenses, topologyCreateIntent,
  codeReaderRoom
}: TopologyInspectorSurfacesProps) {
  const { drawerProject } = topologyExplorationLenses;
  const { createNodeDefaults, openCreateNode, openSearch } = topologyCreateIntent;

  const { t, tKinds, audiencePlain, activeLocale } = topologyPreferences;
  const {
    createNodeOpen, nodeEditTarget, setMeaningEditorState, meaningEditorSource, openMeaningEditor, canCreateNode,
    heldMeaningEditorState, meaningEditorCandidates, setMeaningPreview, applyMeaningEditor,
    closeMeaningEditor, meaningEditorRelations, hoverEdgeCardModel, selectedEdge, clusterHoverCardModel, heldEdgePanelModel,
    edgePanelOpen, setSelectedEdge, createNode, closeCreateNode, createNodePlaces,
    renameConcept, saveConceptDescription, saveCodePath, conceptUnwritten, unreadableDocument, deleteReferrers, deleteLeft, deleteConcept
  } = topologyAuthoring;
  const conceptWritable = canCreateNode && nodeEditTarget !== null;
  // A description being written there asks before the sheet closes over it.
  const tConceptEdit = useTranslations("conceptPanel.edit");
  const tReach = useTranslations("conceptReach");
  // Asked from the map's menu, taken by the concept's panel once it is the one open.
  const [askedEdit, setAskedEdit] = useState<{ nodeId: string; mode: ConceptEditMode } | null>(null);
  const [askedAgent, setAskedAgent] = useState<{ nodeId: string } | null>(null);
  const answeredAgentAsk = useRef(askedAgent);
  /** A domain takes a capability and a capability a component; on the sample both lead to connecting a folder. */
  const createInside = (concept: { kind: string; ref: string } | null) => {
    const kind = concept?.kind === "domain" ? "capability" as const : concept?.kind === "capability" ? "element" as const : null;
    if (!concept || !kind) return undefined;
    return canCreateNode ? () => openCreateNode({ kind, parent: concept.ref }) : () => setNeedsVaultReason("createNeedsVault");
  };
  const closeFullDetail = () => closeKeepingUnsavedText(() => setFullDetailSlug(null));
  const { handleSelectImpactMode } = topologyKeyboard;
  const { handleClose, handleSelect, handleDatasheetClose, closeRelation } = topologyNavigationActions;
  const {
    nodePanelMounted, panelDatasheetModel, panelOpen, meaningEditorOpen, setNodePanelMounted, heldContextMenu,
    contextMenuModel, handleSetPathSource, heldFullDetailModel, fullDetailModel
  } = topologyInspectorState;
  const {
    nodePopoverPositionerRef, detailCloseButtonRef, detailKeyboardTargetRef, handleDatasheetHoverConnection,
    handleDatasheetHoverEvidence, setFullDetailSlug, contextMenuNode, closeContextMenu, FullDetailCard,
    fullDetailOpen
  } = topologyCanvasFocus;
  const { summaryFreshness, summaryHistoryUnavailable, summaryHistoryCut, setNeedsVaultReason, selectedOntologyNode, gitVaultPath, vault, ontologyInsight, placeRoot, documentLost } = topologyVaultReadModel;
  const { projectSource } = topologySourceReadiness;
  const {
    projectSourceLabels, copyNodeHandoff, projectSourceErrorLabel,
    projectSourceProposal, handleProjectSourceConfirmProposal, projectSourceNextActionAvailable,
    handleProjectSourceAction
  } = topologySourceActions;
  const { canvasSelectedGraphNode, resolvedRealmSlug } = topologyGraphProjection;
  const { askAgentAboutSelectedNode } = topologyAgentOrchestration;
  const { talkPresentationVisible } = agentRuntimeController;
  const { handleEnterRealm } = topologyRouteControls;
  const editorHolder = panelDatasheetModel && panelDatasheetModel.nodeId === meaningEditorSource?.id ? holderOf(panelDatasheetModel.groups) : null;
  const panelShown = Boolean(!featurePanelOpen && nodePanelMounted && panelDatasheetModel);
  const reviewTarget = useMemo<ConceptReviewTarget | null>(
    () => panelShown && nodeEditTarget
      ? { slug: nodeEditTarget.vaultSlug, frontmatter: nodeEditTarget.frontmatter }
      : null,
    [panelShown, nodeEditTarget],
  );
  const conceptReview = useConceptReview(reviewTarget);
  const waiting = useWaitingQuestions(gitVaultPath, reviewTarget?.slug ?? null, vault.manifest);
  const chosenCodeConcept = useMemo(
    () => panelShown && nodeEditTarget
      ? { slug: nodeEditTarget.vaultSlug, mtime: nodeEditTarget.mtime }
      : null,
    [panelShown, nodeEditTarget],
  );
  // The reader leaves with the panel, so its file is held for as long as the leaving panel is.
  const heldCodeConcept = useHeldValue(chosenCodeConcept, chosenCodeConcept && `${chosenCodeConcept.slug}\0${chosenCodeConcept.mtime}`);
  const codeConcept = panelShown && !selectedOntologyNode ? heldCodeConcept : chosenCodeConcept;
  const conceptCode = useConceptCodeReader({ concept: codeConcept, selectedId: selectedOntologyNode?.id ?? null, vaultPath: gitVaultPath });
  const waysOut = useConceptWaysOut(panelShown ? panelDatasheetModel : null, gitVaultPath !== null);
  const readerOpen = conceptCode.readerOpen && chosenCodeConcept !== null;
  // The same nodes as the map's walk, so this reads its answer instead of walking Git again.
  const mapEvidence = useMapEvidenceStates({ nodes: ontologyInsight?.nodes, enabled: true });
  const changedEvidenceOf = (nodeId: string | undefined) =>
    nodeId && mapEvidence.availability === "measured" ? mapEvidence.stalePaths.get(nodeId) ?? null : null;
  const changedEvidence = changedEvidenceOf(panelDatasheetModel?.nodeId);
  const codeLink = useConceptCodeLink({
    node: selectedOntologyNode,
    target: conceptWritable ? nodeEditTarget : null,
    vaultHandle: gitVaultPath === null ? null : vault.handle,
    docs: vault.manifest?.docs ?? NO_DOCS,
    nodes: ontologyInsight?.nodes ?? NO_NODES,
    gonePath: changedEvidence?.gone ? changedEvidence.path : null,
    savePath: saveCodePath,
  });
  // Held as the code row's file is, so the leaving panel keeps its height.
  const heldCodeLink = useHeldValue(codeLink, codeLink && `${selectedOntologyNode?.id}\0${codeLink.folder}\0${codeLink.isWanted}\0${codeLink.refusal}`);
  useEffect(() => {
    if (askedAgent === null || answeredAgentAsk.current === askedAgent || askedAgent.nodeId !== selectedOntologyNode?.id) return;
    answeredAgentAsk.current = askedAgent;
    askAgentAboutSelectedNode(changedEvidence);
  });
  const measurePanelWidth = useCallback(
    () => nodePopoverPositionerRef.current?.querySelector<HTMLElement>('[data-testid="map-detail-panel"]')?.offsetWidth ?? 0,
    [nodePopoverPositionerRef],
  );
  const intent = useFocusIntent();
  const { state: readerRoomState, hold: holdReaderRoom, release: releaseReaderRoom, seatSettled: readerSeatSettled } = codeReaderRoom;
  const readerPlacement = useCodeReaderPlacement(readerOpen, nodePopoverPositionerRef, measurePanelWidth, holdReaderRoom);
  const readerShown = readerOpen && readerPlacement !== null && conceptCode.target !== null;
  const readerReplacesList = readerShown && readerPlacement.mode === "replace";
  const { close: closeConceptCode } = conceptCode;
  // The room goes back when the reader closes; the person taking it back closes the reader.
  useEffect(() => {
    if (readerOpen && readerRoomState === "withdrawn") closeConceptCode();
    else if (!readerOpen && readerRoomState !== "none") releaseReaderRoom();
  }, [readerOpen, readerRoomState, closeConceptCode, releaseReaderRoom]);
  // Closing from inside the reader hands focus back to the Code row that opened it.
  const closeReaderToCodeRow = useCallback(() => {
    closeConceptCode();
    intent.focus(() => nodePopoverPositionerRef.current?.querySelector<HTMLElement>(CODE_ROW_SELECTOR), { preventScroll: true });
  }, [closeConceptCode, intent, nodePopoverPositionerRef]);
  useCodeReaderEscape(readerShown, closeReaderToCodeRow);
  // The button leaves for the code row it makes, and the keyboard goes with it.
  const cardCodeLink = codeLink && {
    ...codeLink,
    onPick: () => {
      intent.focus(() => nodePopoverPositionerRef.current?.querySelector<HTMLElement>(CODE_ROW_SELECTOR), { preventScroll: true });
      codeLink.onPick();
    },
  };
  const letGoOfAskedEdit = useCallback(() => setAskedEdit(null), []);
  const askToFindPath = conceptCode.target?.path ?? null;
  const projectNodes = ontologyInsight?.nodes.filter((node) => node.kind === "project") ?? [];
  const onlyProjectNodeId = projectNodes.length === 1 ? projectNodes[0]!.id : null;
  const codeReaderSurface = conceptCode.target && readerPlacement && panelDatasheetModel ? (
    <CodeReader
      key={`${panelDatasheetModel.slug}\0${conceptCode.target.path}`}
      open={readerShown}
      widthPx={readerPlacement.widthPx}
      replacesList={readerPlacement.mode === "replace"}
      conceptTitle={panelDatasheetModel.title}
      target={conceptCode.target}
      reader={conceptCode.reader}
      documentModifiedMs={conceptCode.documentModifiedMs}
      nextSteps={{
        askToFind: askToFindPath ? () => askAgentAboutSelectedNode({ path: askToFindPath, gone: true }) : undefined,
        openCodeFolder: onlyProjectNodeId ? () => handleSelect(onlyProjectNodeId) : undefined,
      }}
      onClose={closeReaderToCodeRow}
    />
  ) : null;
  // One reader slides between its two seats: left of the panel, or over the panel's own place.
  const readerSpacerPx = !readerShown
    ? 0
    : readerReplacesList
      ? Math.max(0, readerPlacement.widthPx - readerPlacement.panelWidthPx)
      : readerPlacement.widthPx + READER_GAP_PX;
  const readerOffsetPx = readerPlacement?.mode === "beside" ? readerPlacement.panelWidthPx + READER_GAP_PX : 0;
  const readerSpacerRef = useRef<HTMLDivElement | null>(null);
  const readerSeatKey = readerShown ? `${readerPlacement.mode}:${readerPlacement.widthPx}` : null;
  // The map is told once the seat's width has landed, so the camera reads the box the reader keeps.
  // `getAnimations()` brings style up to date first, so the width transition this commit starts is
  // among the animations it returns.
  useEffect(() => {
    const spacer = readerSpacerRef.current;
    if (readerSeatKey === null || !spacer) return;
    let cancelled = false;
    const moving = typeof spacer.getAnimations === "function" ? spacer.getAnimations() : [];
    if (moving.length === 0) readerSeatSettled();
    else void Promise.all(moving.map((animation) => animation.finished)).then(() => { if (!cancelled) readerSeatSettled(); }, () => undefined);
    return () => {
      cancelled = true;
    };
  }, [readerSeatKey, readerSeatSettled]);

  return (<>
    <Surface
      open={Boolean(projectsError)}
      origin="top center"
      role="alert"
      className="pointer-events-auto absolute left-1/2 top-[52px] z-40 flex -translate-x-1/2 items-center gap-3 rounded-full border border-[color:var(--color-danger-a32)] bg-[color:var(--color-surface-deep-a98)] px-4 py-2 text-body text-[color:var(--color-text-primary)] shadow-[var(--shadow-elevation-1)]"
    >
      <span className="font-mono text-label uppercase tracking-[var(--tracking-caps-16)] text-[color:var(--color-danger-text)]">
        Error
      </span>
      <span>{heldProjectsError}</span>
      <button
        type="button"
        onClick={() => {
          if (typeof window !== "undefined") window.location.reload();
        }}
        className={controlClass({
          shape: "pill",
          size: "sm",
          className:
            "ml-2 font-mono uppercase tracking-[var(--tracking-caps-14)] hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)]",
        })}
      >
        {t('errorBanner.retry')}
      </button>
    </Surface>
    {!createNodeOpen ? (
      <ProjectDrawer
        project={drawerProject}
        allProjects={renderProjects}
        activeProjectId={null}
        impactMode={impactMode}
        onChangeImpactMode={handleSelectImpactMode}
        onClose={handleClose}
        onSelectProject={(slug) =>
          handleSelect(slug, { preserveImpact: impactMode !== "none" })
        }
        containerLabel={null}
        editable={canCreateNode}
      />
    ) : null}
    <Surface
      open={canCreateNode && createNodeOpen}
      motion="overlay"
      data-testid="topology-create-node-panel"
      data-toast-wall={createNodeOpen ? "right" : undefined}
      data-placement-contract="selected-inspector-aligns-to-right-inset"
      data-fixed-surface-role="selected-node-inspector"
      data-topology-camera-obstacle="side-panel"
      className="topology-ui-scale pointer-events-auto fixed z-30 justify-center inset-x-auto bottom-auto right-[var(--topology-node-popover-right-inset)] top-[var(--topology-node-popover-top)] block"
    >
      <div className="w-[var(--map-panel-width)]">
        <CreateNodeForm
          key={createNodeDefaults.opening}
          folder={placeRoot}
          defaultKind={createNodeDefaults.kind}
          defaultParent={createNodeDefaults.parent}
          places={createNodePlaces}
          primaryLocale={activeLocale}
          secondaryLocale={activeLocale === "en" ? "ko" : "en"}
          onCreate={createNode}
          onOpenExisting={(id) => {
            closeCreateNode();
            handleSelect(id);
          }}
          onClose={closeCreateNode}
        />
      </div>
    </Surface>
    {/* Stays mounted until the panel's `<Surface>` reports `onExited`, drawing the retained model
       as it folds. */}
    {panelShown && panelDatasheetModel ? (
      <div
        ref={nodePopoverPositionerRef}
        data-testid="topology-node-popover-positioner"
        data-toast-wall={panelOpen || meaningEditorOpen ? "right" : undefined}
        data-topology-camera-obstacle={panelOpen ? "side-panel" : "none"}
        data-position-contract="selected-inspector-aligns-to-right-inset"
        data-fixed-surface-role="selected-node-inspector"
        data-fixed-surface-measure-target="topology-node-popover"
        data-selected-inspector-overlap-contract="fixed-surface-hides-overlapping-map-cards"
        data-selected-inspector-gutter-contract="no-phantom-utility-rail"
        data-position-top-token="--topology-node-popover-top"
        data-position-right-inset-token="--topology-node-popover-right-inset"
        // `topology-ui-scale`: the same wide-screen zoom as INDEX and the toolbar. Below `lg` this
        // is a bottom sheet above `--map-panel-bottom-reserve`: top-anchored it grew over the ego
        // graph and past the tab bar. `--map-inspector-max-height` caps the inspector only; the
        // meaning editor keeps `--map-panel-max-height` for its submit row. The wrapper ignores
        // pointers so its unpainted width does not eat map taps; `computeFreeArea` reads the
        // measured width of the obstacle marker.
        className="topology-ui-scale pointer-events-none fixed z-30 justify-center inset-x-auto bottom-auto right-[var(--topology-node-popover-right-inset)] top-[var(--topology-node-popover-top)] block"
      >
        <div className="pointer-events-none relative flex items-start justify-end">
        {/* Holds the reader's width in the panel's box, so the camera and the map's names keep
            clear of it; the width moves on the reflow clock and waits for the text to clear. */}
        <div
          ref={readerSpacerRef}
          aria-hidden
          data-testid="code-reader-slot"
          style={{ width: readerSpacerPx, transitionDelay: readerShown ? undefined : "var(--motion-fast)" }}
          className={`shrink-0 transition-[width] duration-[var(--agent-panel-reflow-duration)] ease-[var(--topology-motion-ease-out)] ${readerShown ? "h-[var(--map-inspector-max-height)]" : ""}`}
        />
        <div className="pointer-events-none grid">
          {panelDatasheetModel ? (
            <div
              inert={readerReplacesList || undefined}
              data-testid="concept-panel-place"
              data-code-reader-replaced={readerReplacesList || undefined}
              style={{ opacity: readerReplacesList ? 0 : 1 }}
              className="col-start-1 row-start-1 flex justify-end transition-opacity duration-[var(--motion-fast)] ease-[var(--motion-ease)]"
            >
            <LeavingDetailPanel
              featureActions={featureActions}
              closeButtonRef={detailCloseButtonRef}
              key={panelDatasheetModel.slug}
              open={panelOpen}
              onExited={() => {
                if (!meaningEditorOpen) setNodePanelMounted(false);
              }}
              nodeId={panelDatasheetModel.nodeId}
              title={panelDatasheetModel.title}
              kind={panelDatasheetModel.kind}
              owner={panelDatasheetModel.owner}
              definition={panelDatasheetModel.definition}
              definitionUnread={panelDatasheetModel.definitionUnread}
              review={conceptReview}
              waiting={waiting}
              powered={panelDatasheetModel.powered}
              summaryStaleness={
                summaryFreshness.has(panelDatasheetModel.slug)
                  ? { behindByDays: summaryFreshness.get(panelDatasheetModel.slug)!.daysBehind }
                  : null
              }
              untoldSummary={
                summaryHistoryUnavailable.has(panelDatasheetModel.slug) ? "unread" : summaryHistoryCut.has(panelDatasheetModel.slug) ? "cut" : null
              }
              groups={panelDatasheetModel.groups}
              reach={panelDatasheetModel.reach}
              updatedAtLabel={panelDatasheetModel.updatedAtLabel}
              mtimeConflict={panelDatasheetModel.mtimeConflict}
              handoffText={projectSource.view
                ? `${panelDatasheetModel.handoffText}\n\n${projectSource.view.handoff}`
                : panelDatasheetModel.handoffText}
              documentAddress={panelDatasheetModel.documentAddress}
              meaningEditAddress={panelDatasheetModel.meaningEditAddress}
              labels={{
                kindLabel: tKinds(normalizeKindLabelKey(panelDatasheetModel.kind)),
                noConnections: t("nodeDatasheet.noConnections"),
                domainLinks: (count) => t("nodeDatasheet.domainLinks", { count }),
                summaryFreshnessPrefix: tSummaryFreshness("prefix"),
                summaryFreshnessLag: summaryFreshness.has(panelDatasheetModel.slug)
                  ? tSummaryFreshness("lag", {
                    count: summaryFreshness.get(panelDatasheetModel.slug)!.daysBehind,
                  })
                  : undefined,
                summaryHistoryUnavailable: tSummaryFreshness("unavailable"),
                summaryHistoryCut: tSummaryFreshness("cutShort"),
                editConflictMessage: tEditProvenance("conflictMessage"),
                close: t("controls.close"),
                openFullDetail: t("nodeDatasheet.openFullDetail"),
                actionsGroupLabel: t("nodeDatasheet.actionsGroupLabel"),
                actionDocument: t("nodeDatasheet.actionDocument"),
                actionEditRelations: t("nodeDatasheet.actionEditRelations"),
                actionEditMenu: t("nodeDatasheet.actionEditMenu"),
                actionMore: t("nodeDatasheet.actionMore"),
                actionCreateLinked: t("nodeDatasheet.actionCreateLinked"),
                actionCopyHandoff: t("nodeDatasheet.actionCopyHandoff"),
                actionAskAgent: t("nodeDatasheet.actionAskAgent"),
                actionAskAgentShort: t("nodeDatasheet.actionAskAgentShort"),
                actionRealm: t("realm.enterAction"),
                actionAskAgentTip: t("nodeDatasheet.actionAskAgentTip"),
                sourceHeading: t("nodeDatasheet.sourceHeading"),
                sourceRecord: t("nodeDatasheet.sourceRecord"),
                sourcePending: t("nodeDatasheet.sourcePending"),
                sourceKind: projectSourceLabels?.sourceKind,
                sourceStatus: projectSourceLabels?.status,
                sourceMeasuredAt: projectSourceLabels?.measuredAt,
                sourceCurrentness: projectSourceLabels?.currentness,
                sourceGap: projectSourceLabels?.gap,
                sourceWhy: projectSourceLabels?.why,
                sourceGapLabel: t("nodeDatasheet.sourceGapLabel"),
                sourceAction: projectSourceLabels?.action,
                sourceBusy: projectSourceLabels?.busy,
              }}
              onSelectConnection={(id) => {
                detailKeyboardTargetRef.current = document.activeElement?.matches(':focus-visible') ? id : null;
                setMeaningEditorState(null);
                handleSelect(id);
              }}
              onHoverConnection={handleDatasheetHoverConnection}
              onHoverEvidence={handleDatasheetHoverEvidence}
              onCopyHandoff={copyNodeHandoff}
              onEditRelations={
                () => {
                  if (meaningEditorSource) {
                    openMeaningEditor({
                      sourceId: meaningEditorSource.id,
                      relation: "dependsOn",
                      targetId: null,
                    });
                  } else {
                    setNeedsVaultReason("editNeedsVault");
                  }
                }
              }
              onCreateLinked={createInside(
                canvasSelectedGraphNode && { kind: canvasSelectedGraphNode.kind, ref: resolveNodeVaultRef(canvasSelectedGraphNode) },
              )}
              askedEdit={askedEdit?.nodeId === panelDatasheetModel.nodeId ? askedEdit.mode : null}
              onAskedEditTaken={letGoOfAskedEdit}
              onRename={conceptWritable ? renameConcept : undefined}
              onSaveDescription={(conceptWritable && !panelDatasheetModel.definitionUnread) || (canCreateNode && conceptUnwritten) ? saveConceptDescription : undefined}
              documentLost={documentLost}
              undocumented={panelDatasheetModel.undocumented}
              unreadableDocument={unreadableDocument ? docsVaultAddress({ slug: unreadableDocument, via: buildTopologyReturnMarker(panelDatasheetModel.nodeId) }) : null}
              deleteConcept={conceptWritable && nodeEditTarget?.vaultSlug ? { fileName: nodeEditTarget.vaultSlug.split("/").at(-1)!, referrers: deleteReferrers, left: deleteLeft, onDelete: deleteConcept } : undefined}
              onAskAgent={() => askAgentAboutSelectedNode(changedEvidence)}
              suppressPrimaryAction={talkPresentationVisible}
              onClose={handleDatasheetClose}
              projectSource={projectSource.view}
              projectSourceLoading={projectSource.loading}
              projectSourceBusy={projectSource.busy}
              projectSourceError={projectSourceErrorLabel}
              projectSourceProposal={projectSourceProposal}
              onProjectSourceConfirmProposal={projectSourceProposal
                ? handleProjectSourceConfirmProposal
                : undefined}
              onProjectSourceAction={projectSourceNextActionAvailable
                ? () => handleProjectSourceAction(handleSelect)
                : undefined}
              onEnterRealm={
                // Only for a container outside any realm.
                resolvedRealmSlug === null && panelDatasheetModel.groups.contains.total > 0
                  ? () => handleEnterRealm(panelDatasheetModel.nodeId)
                  : undefined
              }
              onOpenFullDetail={
                selectedOntologyNode
                  ? () => {
                    const open = () => setFullDetailSlug(selectedOntologyNode.id);
                    if (FullDetailCard) runMorph(open, [morphName("concept", panelDatasheetModel.nodeId)]);
                    else open();
                  }
                  : undefined
              }
              showHandoff={!audiencePlain}
              codeRow={conceptCode.target ? {
                path: conceptCode.target.path,
                citeCount: conceptCode.target.ranges.length,
                readerOpen: conceptCode.readerOpen,
                onToggle: conceptCode.toggle,
                changedEvidence: changedEvidence ? { path: changedEvidence.path, gone: changedEvidence.gone } : null,
              } : undefined}
              waysOut={waysOut}
              codeLink={panelShown && !selectedOntologyNode ? heldCodeLink : cardCodeLink}
            />
            </div>
          ) : null}
          {meaningEditorSource && heldMeaningEditorState ? (
            <MeaningEditorPanel
              key={`meaning:${meaningEditorSource.id}`}
              open={meaningEditorOpen}
              source={meaningEditorSource}
              inside={editorHolder ? tReach(`inside.${editorHolder.kind}`, { name: editorHolder.title }) : null}
              candidates={meaningEditorCandidates}
              relations={meaningEditorRelations}
              initialRelation={heldMeaningEditorState.initialRelation}
              initialTargetId={heldMeaningEditorState.initialTargetId}
              initialWhy={heldMeaningEditorState.initialWhy}
              onPreview={setMeaningPreview}
              onApply={applyMeaningEditor}
              onSearch={openSearch}
              onClose={closeMeaningEditor}
              onExited={() => {
                if (!panelOpen) setNodePanelMounted(false);
                returnFocusIfDropped("map-detail-panel-edit-menu-trigger");
              }}
              className="col-start-1 row-start-1"
            />
          ) : null}
        </div>
        {codeReaderSurface ? (
          <div
            data-testid="code-reader-seat"
            style={{ translate: `${-readerOffsetPx}px 0` }}
            className="pointer-events-none absolute right-0 top-0 transition-[translate] duration-[var(--agent-panel-reflow-duration)] ease-[var(--topology-motion-ease-out)]"
          >
            {codeReaderSurface}
          </div>
        ) : null}
        </div>
      </div>
    ) : null}
    {/* Shows even with node focus; exclusive only with the edge popover, which carries the same
       meaning. */}
    {hoverEdgeCardModel && !selectedEdge && !createNodeOpen ? (
      <OntologyMapEdgeHoverCard
        sentence={hoverEdgeCardModel.sentence}
        typeLabel={hoverEdgeCardModel.typeLabel}
        why={hoverEdgeCardModel.why}
        clickHint={t("edgeHover.clickHint")}
        x={hoverEdgeCardModel.x}
        y={hoverEdgeCardModel.y}
        avoid={hoverEdgeCardModel.avoid}
      />
    ) : null}
    {clusterHoverCardModel && !hoverEdgeCardModel && !createNodeOpen ? (
      <OntologyMapClusterHoverCard
        sentence={clusterHoverCardModel.sentence}
        x={clusterHoverCardModel.x}
        y={clusterHoverCardModel.y}
      />
    ) : null}
    {/* `Surface` owns the exit window, class and `inert`; `useHeldValue` holds the model through
       it. */}
    {heldEdgePanelModel ? (
      <Surface
        open={edgePanelOpen}
        data-testid="topology-edge-popover-positioner"
        data-toast-wall={edgePanelOpen ? "right" : undefined}
        // With the dock open, globals.css moves this card left by the dock width, like the node
        // inspector.
        data-fixed-surface-role="selected-node-inspector"
        className="topology-ui-scale fixed z-30 justify-center inset-x-auto right-[var(--topology-node-popover-right-inset)] top-[var(--topology-node-popover-top)] block"
      >
        <OntologyMapEdgePanel
          sentence={heldEdgePanelModel.sentence}
          typeLabel={heldEdgePanelModel.typeLabel}
          fromId={heldEdgePanelModel.fromId}
          toId={heldEdgePanelModel.toId}
          fromTitle={heldEdgePanelModel.fromTitle}
          toTitle={heldEdgePanelModel.toTitle}
          why={heldEdgePanelModel.why}
          declaredBy={heldEdgePanelModel.declaredBy}
          updatedAtLabel={heldEdgePanelModel.updatedAtLabel}
          meaningEditAddress={heldEdgePanelModel.meaningEditAddress}
          onEditRelation={
            heldEdgePanelModel.meaningRelation
              ? () => {
                if (heldEdgePanelModel.contextualEditable && heldEdgePanelModel.declaringId === heldEdgePanelModel.fromId) {
                  openMeaningEditor({
                    sourceId: heldEdgePanelModel.fromId,
                    relation: heldEdgePanelModel.meaningRelation!,
                    targetId: heldEdgePanelModel.toId,
                  });
                } else if (heldEdgePanelModel.contextualEditable && heldEdgePanelModel.declaringId) {
                  openMeaningEditor({ sourceId: heldEdgePanelModel.declaringId });
                } else if (canCreateNode) {
                  openMeaningEditor({ sourceId: heldEdgePanelModel.fromId });
                } else {
                  setNeedsVaultReason("editNeedsVault");
                }
                setSelectedEdge(null);
              }
              : undefined
          }
          noReasonHint={heldEdgePanelModel.why ? null : t("edgePanel.noReason")}
          labels={{
            kicker: t("edgePanel.kicker"),
            declaredByLabel: t("edgePanel.declaredBy"),
            editRelation: t("edgePanel.editRelation"),
            close: t("edgePanel.close"),
            openDoc: t("edgePanel.openDoc"),
          }}
          onSelectNode={(id) => {
            setMeaningEditorState(null);
            setSelectedEdge(null);
            handleSelect(id);
          }}
          onClose={closeRelation}
          className="pointer-events-auto"
        />
      </Surface>
    ) : null}
    {/* A held model keeps the slot and `Surface`'s `open` decides visibility; a separate mount
       flag would need setState in an effect. */}
    {heldContextMenu ? (
      <OntologyMapContextMenu
        open={Boolean(contextMenuNode && contextMenuModel)}
        position={heldContextMenu.anchor}
        groups={conceptMenuGroups(heldContextMenu.model, {
          openFullDetail: () => {
            handleSelect(heldContextMenu.model.nodeId);
            setFullDetailSlug(heldContextMenu.model.nodeId);
          },
          enterRealm: resolvedRealmSlug === null && heldContextMenu.model.holdsConcepts
            ? () => handleEnterRealm(heldContextMenu.model.nodeId)
            : null,
          createLinked: createInside(heldContextMenu.model) ?? null,
          edit: canCreateNode && heldContextMenu.model.documentAddress && heldContextMenu.model.kind !== "document"
            ? (mode) => {
              handleSelect(heldContextMenu.model.nodeId);
              setAskedEdit({ nodeId: heldContextMenu.model.nodeId, mode });
            }
            : null,
          askAgent: () => {
            handleSelect(heldContextMenu.model.nodeId);
            setAskedAgent({ nodeId: heldContextMenu.model.nodeId });
          },
          copyHandoff: audiencePlain ? null : () => copyNodeHandoff(heldContextMenu.model.handoffText),
          findPath: () => handleSetPathSource(heldContextMenu.model.nodeId),
        }, t, tConceptEdit)}
        onClose={closeContextMenu}
        ariaLabel={t("nodeDatasheet.contextMenuAriaLabel", { name: heldContextMenu.model.title })}
        onExited={() => returnFocusIfDropped("ontology-map-canvas")}
      />
    ) : null}
    {/* A centred sheet over the dimmed map: `Dialog` owns trap, Escape, scrim close and focus return. */}
    {heldFullDetailModel && FullDetailCard ? (
      <Dialog
        open={fullDetailOpen && fullDetailModel !== null}
        onClose={closeFullDetail}
        size="lg"
        labelledBy={FULL_DETAIL_TITLE_ID}
        initialFocus="none"
        testId="topology-full-detail-positioner"
        className="p-0"
      >
        <FullDetailCard
          node={heldFullDetailModel.node}
          groups={heldFullDetailModel.groups}
          reach={heldFullDetailModel.reach}
          titleId={FULL_DETAIL_TITLE_ID}
          bodyMarkdown={heldFullDetailModel.bodyMarkdown}
          explanationEdit={heldFullDetailModel.explanationEdit}
          documentAddress={heldFullDetailModel.documentAddress}
          mentionDocumentAddress={heldFullDetailModel.mentionDocumentAddress}
          codeLocations={heldFullDetailModel.codeLocations}
          codePath={heldFullDetailModel.codePath}
          isCodePathOwn={heldFullDetailModel.isCodePathOwn}
          changedEvidence={changedEvidenceOf(heldFullDetailModel.node.id)}
          codeLink={heldFullDetailModel.node.id === selectedOntologyNode?.id ? codeLink : null}
          changedSinceReview={heldFullDetailModel.node.id === panelDatasheetModel?.nodeId ? conceptReview.changedSinceReview : null}
          projectSource={projectSource.view}
          projectSourceLabels={projectSourceLabels}
          projectSourceBusy={projectSource.busy}
          projectSourceError={projectSourceErrorLabel}
          onProjectSourceAction={projectSourceNextActionAvailable
            ? () => handleProjectSourceAction(handleSelect)
            : undefined}
          onSelectNode={(id) => closeKeepingUnsavedText(() => handleSelect(id))}
          onClose={closeFullDetail}
        />
      </Dialog>
    ) : null}
  </>);
}
