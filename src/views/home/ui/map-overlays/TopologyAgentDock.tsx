import type { VaultAgentPrefill } from "../../model/agent/agent-chat-door";
import type { useAcpRuntimeController } from "../../model/agent/use-acp-runtime-controller";
import type { useHomeWorkbenchController } from "../../model/use-home-workbench-controller";
import type { useTopologyAgentActivity } from "../../model/agent/use-topology-agent-activity";
import type { useTopologyAgentOrchestration } from "../../model/agent/use-topology-agent-orchestration";
import type { useTopologyTurnCapture } from "../../model/agent/use-topology-turn-capture";
import type { useTopologyAuthoring } from "../../model/authoring/use-topology-authoring";
import type { useTopologyCanvasFocus } from "../../model/use-topology-canvas-focus";
import type { useTopologyNavigationActions } from "../../model/use-topology-navigation-actions";
import type { useTopologyPreferences } from "../../model/use-topology-preferences";
import type { useTopologyVaultReadModel } from "../../model/use-topology-vault-read-model";

import { resolveNodeAgentTarget } from "@/entities/knowledge-graph";
import { AGENT_DOCK_INSET_SURFACE_CLASS, agentDockReflowStyle, Surface, WidgetErrorFallback } from "@/shared/ui";
import { ErrorBoundary } from "@/shared/ui/fallbacks/error-boundary";
import { AcpChatPanel, AcpChatResizeHandle, DOCK_SETTLE_FALLBACK_MS } from "@/widgets/acp-chat-panel";
import { AnalysisWorkbench } from "@/widgets/analysis-workbench";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, lazy } from "react";
import { SilentSuspense } from "@/shared/ui/fallbacks/silent-suspense";
import { useTranslations } from 'use-intl';
import { subjectSuggestions } from "@/features/acp-session";
import { createChatDraftStore, reportChatDraftPresence, type ChatDraftPresence } from "../../model/agent/chat-draft-store";
import { focusAnswererPicker } from "../../model/agent/answerer-focus";
import { directAnswererValue } from "@/shared/ui/agent-dock/answerer-picker";

/** About two thirds of a second at 60 Hz: a dock still mounting is drawn well within it. */
const ANSWERER_FOCUS_MAX_FRAMES = 40;
const VaultAgentPanel = lazy(() => import("@/widgets/vault-agent-panel").then((m) => ({ default: m.VaultAgentPanel })));

interface TopologyAgentDockProps {
  vaultAgentPrefill: VaultAgentPrefill | null;
  chatSuggestions: import("@/features/acp-session/model/chat-suggestions/chat-suggestions").ChatSuggestion[];
  routeState: import("@/views/home/model/route-state/url-state").HomeRouteState;
  topologyCanvasFocus: Pick<ReturnType<typeof useTopologyCanvasFocus>, "chatKnownSlugs" | "chatKnownRelations" | "handleChatHoverSlug">;
  topologyAuthoring: Pick<ReturnType<typeof useTopologyAuthoring>, "edgePanelModel" | "selectedEdge" | "setAcpRelationPreview">;
  topologyTurnCapture: Pick<
    ReturnType<typeof useTopologyTurnCapture>,
    "meaningAnalysisContext" | "analysisCapture" | "captureTaskBaseline"
  >;
  topologyAgentActivity: Pick<
    ReturnType<typeof useTopologyAgentActivity>,
    | "acpTurnStartedAtRef"
    | "acpMcpServers"
    | "handleAcpTurnActivityChange"
    | "handleAcpWorkReceipt"
  >;
  acpRuntimeController: Pick<
    ReturnType<typeof useAcpRuntimeController>,
    | "chatMounted"
    | "chatWidth"
    | "scheduleAcpSessionStart"
    | "setChatMounted"
    | "agentOpeningRequest"
    | "setAgentOpeningRequest"
    | "acpRuntime"
    | "acpRuntimes"
    | "chooseAcpRuntime"
    | "setAcpPresentationVisible"
    | "investigationBasis"
  >;
  homeWorkbenchController: Pick<
    ReturnType<typeof useHomeWorkbenchController>,
    "acpDockFrameOpen" | "agentDockUsesSheet" | "acpChatOpen"
  >;
  topologyNavigationActions: Pick<ReturnType<typeof useTopologyNavigationActions>, "handleSelect" | "handleChatSuggestionAction" | "handleAcpMapIntent">;
  topologyAgentOrchestration: Pick<
    ReturnType<typeof useTopologyAgentOrchestration>,
    | "keyChatOpen"
    | "closeVaultAgent"
    | "vaultAgentScreenContext"
    | "askPrefill"
    | "runtimeChatOpen"
    | "businessFlowRequest"
    | "conversationReturnedOnItsOwn"
    | "conversationPutAway"
    | "chooseAnswerer"
    | "answererFocus"
    | "directAnswerers"
    | "codingAgentAnswerers"
    | "directProvider"
    | "localEndpoint"
  >;
  topologyPreferences: Pick<ReturnType<typeof useTopologyPreferences>, "t" | "tWorkbench">;
  topologyVaultReadModel: Pick<
    ReturnType<typeof useTopologyVaultReadModel>,
    | "gitVaultPath"
    | "ontologyInsight"
    | "vault"
    | "selectedOntologyNode"
  >;
}

export function TopologyAgentDock({
  vaultAgentPrefill: incomingPrefill, chatSuggestions, routeState, topologyVaultReadModel, topologyPreferences,
  topologyAgentOrchestration, topologyNavigationActions, homeWorkbenchController, acpRuntimeController,
  topologyAgentActivity, topologyTurnCapture, topologyAuthoring, topologyCanvasFocus
}: TopologyAgentDockProps) {
  const tGray=useTranslations('grayArea');
  const [investigationRefused,setInvestigationRefused]=useState(false);
  const { gitVaultPath, ontologyInsight, vault, selectedOntologyNode } = topologyVaultReadModel;
  const vaultAgentPrefill=incomingPrefill?.context&&incomingPrefill.context.vaultPath!==gitVaultPath?null:incomingPrefill;
  const { t, tWorkbench } = topologyPreferences;
  const {
    keyChatOpen, closeVaultAgent, vaultAgentScreenContext, askPrefill, runtimeChatOpen,
    businessFlowRequest, conversationReturnedOnItsOwn, conversationPutAway, chooseAnswerer, answererFocus,
    directAnswerers, codingAgentAnswerers, directProvider, localEndpoint
  } = topologyAgentOrchestration;
  // A dock opened by the picker gives focus to its picker, not to its usual first control.
  const takesFocusOnOpen = !conversationReturnedOnItsOwn && answererFocus === null;
  useLayoutEffect(() => {
    if (!answererFocus) return undefined;
    return focusAnswererPicker(answererFocus.dock, ANSWERER_FOCUS_MAX_FRAMES);
  }, [answererFocus]);
  const answerers = useMemo(
    () => ({ codingAgents: codingAgentAnswerers, direct: directAnswerers, onChoose: chooseAnswerer }),
    [codingAgentAnswerers, directAnswerers, chooseAnswerer],
  );
  const { handleSelect, handleChatSuggestionAction, handleAcpMapIntent } = topologyNavigationActions;
  const { acpDockFrameOpen, agentDockUsesSheet, acpChatOpen } = homeWorkbenchController;
  const {
    chatMounted, chatWidth, scheduleAcpSessionStart, setChatMounted, agentOpeningRequest,
    setAgentOpeningRequest, acpRuntime, acpRuntimes, chooseAcpRuntime, setAcpPresentationVisible,investigationBasis
  } = acpRuntimeController;
  const { acpTurnStartedAtRef, acpMcpServers, handleAcpTurnActivityChange, handleAcpWorkReceipt } = topologyAgentActivity;
  const { meaningAnalysisContext, analysisCapture, captureTaskBaseline } = topologyTurnCapture;
  const { edgePanelModel, setAcpRelationPreview } = topologyAuthoring;
  const draftStore = useMemo(() => createChatDraftStore(vault.handle), [vault.handle]);
  const draftContextKey=JSON.stringify([gitVaultPath,vaultAgentPrefill?.nonce,investigationBasis?.nonce]);
  const [draftContext,setDraftContext]=useState<ChatDraftPresence>(null);
  const handleDraftPresence = useMemo(
    () => reportChatDraftPresence.bind(null, draftStore, draftContextKey, setDraftContext),
    [draftContextKey, draftStore],
  );
  const preparedContext=vaultAgentPrefill?.context?.vaultPath===gitVaultPath && (draftContext?.key!==draftContextKey||!draftContext.retired) ? vaultAgentPrefill?.context?.label : null;
  const investigationLabel=investigationBasis?.vaultPath===gitVaultPath && (draftContext?.key!==draftContextKey||!draftContext.retired)?investigationBasis.label:null;
  const composerSubject = investigationLabel??preparedContext ?? (edgePanelModel ? null : selectedOntologyNode?.display ?? selectedOntologyNode?.title ?? null);
  const subjectRef = selectedOntologyNode ? resolveNodeAgentTarget(selectedOntologyNode).ref ?? selectedOntologyNode.id : null;
  const dockSuggestions = useMemo(
    () => composerSubject && subjectRef ? subjectSuggestions({ slug: subjectRef, label: composerSubject }) : chatSuggestions,
    [chatSuggestions, composerSubject, subjectRef],
  );
  const { chatKnownSlugs, chatKnownRelations, handleChatHoverSlug } = topologyCanvasFocus;

  // The frame's width transition starts the session at its end; this starts it when none runs.
  const reflowFallbackRef = useRef(0);
  useEffect(() => {
    if (!acpDockFrameOpen || acpChatOpen) return;
    reflowFallbackRef.current = window.setTimeout(scheduleAcpSessionStart, DOCK_SETTLE_FALLBACK_MS);
    return () => window.clearTimeout(reflowFallbackRef.current);
  }, [acpDockFrameOpen, acpChatOpen, scheduleAcpSessionStart]);

  return (<>
    <ErrorBoundary
      fallback={({ error, reset }) => (
        <WidgetErrorFallback
          error={error}
          onReset={reset}
          title={t('widgetError.panelTitle')}
          body={t('widgetError.body')}
          retryLabel={t('widgetError.retry')}
          className="m-2 w-[320px] shrink-0"
        />
      )}
    >
      <SilentSuspense>
        <VaultAgentPanel
          // Never while the coding-agent branch holds the panel, or a URL request raises a second
          // one.
          open={keyChatOpen}
          onClose={closeVaultAgent}
          vaultPath={gitVaultPath}
          provider={directProvider}
          localEndpoint={localEndpoint}
          answerers={answerers}
          insight={ontologyInsight}
          manifest={vault.manifest}
          screenContext={vaultAgentScreenContext}
          subjectTitle={edgePanelModel ? null : selectedOntologyNode?.display ?? selectedOntologyNode?.title ?? null}
          onFocusNode={(slug) => handleSelect(slug)}
          onHoverSlug={handleChatHoverSlug}
          onOpenFolder={() => void vault.open()}
          onConnectSource={() => handleChatSuggestionAction({ kind: 'connectSource', params: {} })}
          resizeHandle={agentDockUsesSheet ? null : (
            <AcpChatResizeHandle width={chatWidth.width} onWidth={chatWidth.setWidth} onCommit={chatWidth.commitWidth} />
          )}
          prefillRequest={vaultAgentPrefill ?? askPrefill}
          takesFocusOnOpen={takesFocusOnOpen}
          putAway={conversationPutAway}
        />
      </SilentSuspense>
    </ErrorBoundary>
    {/* The user's own coding agent, sharing the key branch's slot; it stands beside the map, never
       over it. */}
    {gitVaultPath ? (
      <div
        data-agent-dock-frame="true"
        data-right-dock={acpDockFrameOpen || chatMounted ? "chat" : undefined}
        style={{
          width: acpDockFrameOpen ? agentDockUsesSheet ? '100%' : `${chatWidth.width}px` : "0px",
          ...agentDockReflowStyle("width"),
        }}
        onTransitionEnd={(event) => {
          if (event.target !== event.currentTarget || event.propertyName !== "width") return;
          // Layout claims space before the session launches, so ACP boot cannot interrupt finished
          // motion.
          if (!acpDockFrameOpen || acpChatOpen) return;
          window.clearTimeout(reflowFallbackRef.current);
          scheduleAcpSessionStart();
        }}
        className="absolute right-0 top-0 bottom-[var(--topology-mobile-bottom-tab-reserve)] z-30 min-h-0 shrink-0 overflow-hidden bg-[color:var(--color-canvas)] lg:relative lg:inset-auto lg:z-auto"
      >
        {runtimeChatOpen || chatMounted ? (
          <Surface
            open={acpDockFrameOpen}
            as="aside"
            motion="overlay"
            // Mount and open are separate so the exit animation runs. A running turn stays mounted
            // behind the closed dock; an idle panel unmounts on exit.
            onExited={() => { if (acpTurnStartedAtRef.current === null) setChatMounted(false); }}
            data-agent-dock-surface="inset"
            data-toast-wall="right"
            style={{
              width: agentDockUsesSheet ? 'calc(100% - var(--chrome-inset) * 2)' : `calc(${chatWidth.width}px - var(--chrome-inset))`,
            }}
            // Only the outer frame animates, or the pinned content re-wraps every frame.
            className={`${AGENT_DOCK_INSET_SURFACE_CLASS} flex min-h-0 shrink-0 flex-col p-4`}
          >
            <AcpChatResizeHandle
              width={chatWidth.width}
              onWidth={chatWidth.setWidth}
              onCommit={chatWidth.commitWidth}
            />
            <ErrorBoundary
              fallback={({ error, reset }) => (
                <WidgetErrorFallback
                  error={error}
                  onReset={reset}
                  title={t('widgetError.panelTitle')}
                  body={t('widgetError.body')}
                  retryLabel={t('widgetError.retry')}
                  className="min-h-0 flex-1"
                />
              )}
            >
              <AnalysisWorkbench
                takesFocusOnOpen={takesFocusOnOpen}
                returnFocusSelector={'[data-testid="topology-vault-agent-toggle"]'}
                context={meaningAnalysisContext}
                capture={analysisCapture}
                conversationLabel={investigationLabel??preparedContext}
                contextLabel={edgePanelModel?.sentence ?? selectedOntologyNode?.display ?? selectedOntologyNode?.title ?? tWorkbench('wholeProject')}
                contextKind={edgePanelModel ? null : selectedOntologyNode?.kind ?? null}
                open={acpDockFrameOpen}
                onClose={closeVaultAgent}
                conversation={acpRuntime && gitVaultPath ? <>
                  {investigationRefused?<p role="status" className="mb-2 text-caption text-[color:var(--color-text-secondary)]">{tGray('continuation.refused')}</p>:null}
                  <AcpChatPanel
                  // A session is bound to one process, so changing the runtime rebuilds the panel.
                  key={`${gitVaultPath}:${acpRuntime.id}:${investigationBasis?.vaultPath===gitVaultPath?investigationBasis.sourceRoot??'':''}`}
                  keepKey={investigationBasis?.vaultPath===gitVaultPath&&investigationBasis.sourceRoot?undefined:`map:${gitVaultPath}:${acpRuntime.id}`}
                  runtimeId={acpRuntime.id}
                  runtimeLabel={acpRuntime.label}
                  runtimes={acpRuntimes}
                  onRuntimeChange={chooseAcpRuntime}
                  directAnswerers={directAnswerers}
                  onChooseDirect={(provider) => chooseAnswerer(directAnswererValue(provider))}
                  vaultRoot={gitVaultPath}
                  mcpServers={acpMcpServers}
                  sessionEnabled={acpChatOpen}
                  resumeLatest
                  prefillRequest={vaultAgentPrefill ?? askPrefill}
                  openingRequest={agentOpeningRequest}
                  requestScopeKey={JSON.stringify([gitVaultPath, 'meaning'])}
                  draftStore={draftStore}
                  onOpeningRequestSent={(nonce) => {setAgentOpeningRequest((current) => current?.nonce === nonce ? null : current);setInvestigationRefused(false);}}
                  onOpeningRequestRejected={(nonce) => {setAgentOpeningRequest((current) => current?.nonce === nonce ? null : current);setInvestigationRefused(true);}}
                  suggestions={dockSuggestions}
                  composerSubject={composerSubject}
                  onDraftPresenceChange={handleDraftPresence}
                  onSuggestionAction={handleChatSuggestionAction}
                  knownSlugs={chatKnownSlugs}
                  knownRelations={chatKnownRelations}
                  presentationIntent={routeState.askBusinessFlow ? 'business-flow' : null}
                  presentationRequest={routeState.askBusinessFlow ? businessFlowRequest : null}
                  onPresentationVisibilityChange={setAcpPresentationVisible}
                  onHoverSlug={handleChatHoverSlug}
                  onTurnActivityChange={handleAcpTurnActivityChange}
                  onMapIntent={handleAcpMapIntent}
                  onOntologyRelationPreviewChange={setAcpRelationPreview}
                  onWorkReceipt={handleAcpWorkReceipt}
                  captureTaskBaseline={captureTaskBaseline}
                  meaningTransitionContext={vault.handle ? { handle: vault.handle, fileHandles: vault.fileHandles, writable: vault.status === 'loaded' } : undefined}
                  // The workbench owns the one close button and the `h2` context label, so the
                  // panel repeats neither.
                  onTurnStarted={analysisCapture.onTurnStarted}
                /></> : undefined}
              />
            </ErrorBoundary>
          </Surface>
        ) : null}
      </div>
    ) : null}
  </>);
}
