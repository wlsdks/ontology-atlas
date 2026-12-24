import type { VaultAgentPrefill } from "../../model/agent/agent-chat-door";
import type { useAcpRuntimeController } from "../../model/agent/use-acp-runtime-controller";
import type { useHomeWorkbenchController } from "../../model/use-home-workbench-controller";
import type { useFirstMapRun } from "../../model/agent/use-first-map-run";
import type { useTopologyAgentActivity } from "../../model/agent/use-topology-agent-activity";
import type { useTopologyAgentOrchestration } from "../../model/agent/use-topology-agent-orchestration";
import type { useTopologyTurnCapture } from "../../model/agent/use-topology-turn-capture";
import type { GrayAreaAsk } from "../../model/gray-area/use-gray-area-ask";
import type { useTopologyAuthoring } from "../../model/authoring/use-topology-authoring";
import type { useTopologyCanvasFocus } from "../../model/use-topology-canvas-focus";
import type { useTopologyNavigationActions } from "../../model/use-topology-navigation-actions";
import type { useTopologyPreferences } from "../../model/use-topology-preferences";
import type { useTopologyVaultReadModel } from "../../model/use-topology-vault-read-model";

import { resolveNodeAgentTarget } from "@/entities/knowledge-graph";
import { AGENT_DOCK_INSET_SURFACE_CLASS, agentDockReflowStyle, Surface, WidgetErrorFallback } from "@/shared/ui";
import { ErrorBoundary } from "@/shared/ui/fallbacks/error-boundary";
import { DESTINATION_ADDRESS } from "@/shared/config/destinations";
import { AcpChatPanel, AcpChatResizeHandle, dockReflowRunning, settleRequest, useSayNotSent } from "@/widgets/acp-chat-panel";
import { AnalysisWorkbench } from "@/widgets/analysis-workbench";
import { VaultAgentPanel } from "@/widgets/vault-agent-panel";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { SilentSuspense } from "@/shared/ui/fallbacks/silent-suspense";
import { useTranslations } from 'use-intl';
import { subjectSuggestions } from "@/features/acp-session";
import { createChatDraftStore } from "@/shared/lib/agent-chat/chat-drafts";
import { reportChatDraftPresence, type ChatDraftPresence } from "../../model/agent/chat-draft-presence";
import { useMapRequestsGivenBack } from "../../model/agent/use-map-requests-given-back";
import { followSession } from "../../model/agent/agent-marks/use-agent-work";
import { focusAnswererPicker } from "../../model/agent/answerer-focus";
import { directAnswererValue } from "@/shared/ui/agent-dock/answerer-picker";
import type { AcpTurnActivity } from "@/features/acp-session";
import { useFixChecksUnderWay, useShownFixConversation } from "@/features/workarounds-fix";
import { FixConversationPanel } from "./FixConversationPanel";

/** The name the map's own conversation reports its turn under. */
const MAP_CONVERSATION = "map";

interface TopologyAgentDockProps {
  /** What the Map's start screen hears of the turn that makes the first map. */
  firstMapReports: ReturnType<typeof useFirstMapRun>["reports"];
  /** The question asked from the check of missing parts, and whether that check is open. */
  grayAreaAsk?: GrayAreaAsk;
  grayAreaOpen?: boolean;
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
    | "startAcpSession"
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
    "acpDockFrameOpen" | "acpChatOpen"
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
  firstMapReports, grayAreaAsk, grayAreaOpen = false, vaultAgentPrefill: incomingPrefill, chatSuggestions, routeState, topologyVaultReadModel, topologyPreferences,
  topologyAgentOrchestration, topologyNavigationActions, homeWorkbenchController, acpRuntimeController,
  topologyAgentActivity, topologyTurnCapture, topologyAuthoring, topologyCanvasFocus
}: TopologyAgentDockProps) {
  const tGray=useTranslations('grayArea');
  const sayNotSent=useSayNotSent();
  const fixConversation = useShownFixConversation();
  const fixChecks = useFixChecksUnderWay();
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
    return focusAnswererPicker(answererFocus.dock);
  }, [answererFocus]);
  const answerers = useMemo(
    () => ({ codingAgents: codingAgentAnswerers, direct: directAnswerers, onChoose: chooseAnswerer }),
    [codingAgentAnswerers, directAnswerers, chooseAnswerer],
  );
  const { handleSelect, handleChatSuggestionAction, handleAcpMapIntent } = topologyNavigationActions;
  const { acpDockFrameOpen, acpChatOpen } = homeWorkbenchController;
  const {
    chatMounted, chatWidth, startAcpSession, setChatMounted, agentOpeningRequest,
    setAgentOpeningRequest, acpRuntime, acpRuntimes, chooseAcpRuntime, setAcpPresentationVisible,investigationBasis
  } = acpRuntimeController;
  const { acpTurnStartedAtRef, acpMcpServers, handleAcpTurnActivityChange, handleAcpWorkReceipt } = topologyAgentActivity;
  const tellMapTurn = useCallback((activity: AcpTurnActivity | null) => handleAcpTurnActivityChange(MAP_CONVERSATION, activity), [handleAcpTurnActivityChange]);
  const { meaningAnalysisContext, analysisCapture, captureTaskBaseline } = topologyTurnCapture;
  const { edgePanelModel, setAcpRelationPreview } = topologyAuthoring;
  const draftStore = useMemo(() => createChatDraftStore(gitVaultPath && `map:${gitVaultPath}`), [gitVaultPath]);
  const preparedRequest = vaultAgentPrefill ?? askPrefill;
  const draftContextKey=JSON.stringify([gitVaultPath,vaultAgentPrefill?.nonce,investigationBasis?.nonce]);
  const [draftContext,setDraftContext]=useState<ChatDraftPresence>(null);
  const handleDraftPresence = useMemo(
    () => reportChatDraftPresence.bind(null, draftStore, draftContextKey, setDraftContext),
    [draftContextKey, draftStore],
  );
  const preparedContext=vaultAgentPrefill?.context?.vaultPath===gitVaultPath && (draftContext?.key!==draftContextKey||!draftContext.retired) ? vaultAgentPrefill?.context?.label : null;
  const investigationLabel=investigationBasis?.vaultPath===gitVaultPath && (draftContext?.key!==draftContextKey||!draftContext.retired)?investigationBasis.label:null;
  const selectedName = selectedOntologyNode?.display ?? selectedOntologyNode?.title ?? null;
  const checkedSubject = investigationLabel ?? preparedContext ?? null;
  const composerSubject = checkedSubject ?? (edgePanelModel ? null : selectedName);
  const subjectRef = selectedOntologyNode ? resolveNodeAgentTarget(selectedOntologyNode).ref ?? selectedOntologyNode.id : null;
  // A question about a checked gap names its own subject, so the selected concept is not told beside it.
  const selectedConcept = useMemo(
    () => checkedSubject === null && composerSubject && subjectRef && selectedName ? { slug: subjectRef, label: selectedName } : null,
    [checkedSubject, composerSubject, selectedName, subjectRef],
  );
  const dockSuggestions = useMemo(
    // The slug sent is the selected concept's, so the name shown is too, whatever a check asks about.
    () => composerSubject && subjectRef && selectedName ? subjectSuggestions({ slug: subjectRef, label: selectedName }) : chatSuggestions,
    [chatSuggestions, composerSubject, selectedName, subjectRef],
  );
  const { chatKnownSlugs, chatKnownRelations, handleChatHoverSlug } = topologyCanvasFocus;
  const keepsConversation = !(investigationBasis?.vaultPath === gitVaultPath && investigationBasis.sourceRoot);
  // The frame's width transition starts the session at its end; with none running it starts now.
  const dockFrameRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!acpDockFrameOpen || acpChatOpen) return;
    if (!dockReflowRunning(dockFrameRef.current)) startAcpSession();
  }, [acpDockFrameOpen, acpChatOpen, startAcpSession]);

  /*
   * A question asked from the check of missing parts keeps one conversation under a key of its own: it
   * answers in a seat nobody sees while the dock is closed, and moves to the dock when that opens.
   */
  const checkKey = acpRuntime && gitVaultPath && grayAreaAsk && investigationBasis?.vaultPath === gitVaultPath && investigationBasis.nonce === grayAreaAsk.nonce
    ? `map-check:${gitVaultPath}:${investigationBasis.sourceRoot ?? ''}:${acpRuntime.id}`
    : null;
  const askReports = checkKey ? grayAreaAsk?.reports : undefined;
  const { onTurnStarted: captureTurn } = analysisCapture;
  const turnStarted = useCallback<typeof captureTurn>((start) => {
    askReports?.onTurnStarted(start);
    return captureTurn(start);
  }, [askReports, captureTurn]);
  useMapRequestsGivenBack({
    vaultRoot: gitVaultPath, runtimeId: acpRuntime?.id ?? null, checkKey, checkLabel: investigationBasis?.label ?? null, fixKey: fixConversation?.conversation.key ?? null,
    request: agentOpeningRequest, setRequest: setAgentOpeningRequest, onCheckGivenBack: grayAreaAsk?.refuse,
  });
  /** Held through the dock's opening too, which stops the other conversations' session while its width moves. */
  const checkGoesOn = checkKey !== null && (grayAreaOpen || grayAreaAsk?.run?.state === 'running');
  /** The dock's surface still holds its conversation: open, closing, or behind the map with a turn running. */
  const [surfaceHeld, setSurfaceHeld] = useState(acpDockFrameOpen);
  if (acpDockFrameOpen && !surfaceHeld) setSurfaceHeld(true);
  const dockHolds = surfaceHeld && (runtimeChatOpen || chatMounted);
  /** A check runs on while the dock shows something else, such as the conversation of the fix it checks. */
  const checksOutOfSight = fixChecks.filter(({ conversation }) => !(runtimeChatOpen || chatMounted) || conversation.key !== fixConversation?.conversation.key);
  const mapConversation = acpRuntime && gitVaultPath ? (
    <AcpChatPanel
    // A session is bound to one process, so changing the runtime rebuilds the panel.
    key={checkKey ?? `${gitVaultPath}:${acpRuntime.id}:${investigationBasis?.vaultPath===gitVaultPath?investigationBasis.sourceRoot??'':''}`}
    keepKey={checkKey ?? `map:${gitVaultPath}:${acpRuntime.id}`}
    kept={checkKey !== null || keepsConversation}
    parksTurns={checkKey ? 'chosen' : undefined}
    runtimeId={acpRuntime.id}
    runtimeLabel={acpRuntime.label}
    runtimes={acpRuntimes}
    onRuntimeChange={chooseAcpRuntime}
    directAnswerers={directAnswerers}
    onChooseDirect={(provider) => chooseAnswerer(directAnswererValue(provider))}
    vaultRoot={gitVaultPath}
    askDoor={DESTINATION_ADDRESS.map}
    mcpServers={acpMcpServers}
    sessionEnabled={acpChatOpen || checkGoesOn}
    resumeLatest
    // The built-in panel takes it while that is the one open; both write the dock's one draft.
    prefillRequest={keyChatOpen ? null : preparedRequest}
    openingRequest={agentOpeningRequest}
    requestScopeKey={JSON.stringify([gitVaultPath, 'meaning'])}
    draftStore={draftStore}
    onOpeningRequestSent={(nonce) => {
      settleRequest(nonce);
      // Kept past its send, so the tool the person picks while it runs can take it over.
      setAgentOpeningRequest((current) => current?.nonce === nonce && (!keepsConversation || current.investigation) ? null : current);
      setInvestigationRefused(false);
    }}
    onOpeningRequestRejected={(nonce) => {settleRequest(nonce);setAgentOpeningRequest((current) => current?.nonce === nonce ? null : current);setInvestigationRefused(true);grayAreaAsk?.refuse(nonce);if(checkKey)sayNotSent(investigationBasis?.label);}}
    suggestions={dockSuggestions}
    composerSubject={composerSubject}
    selectedConcept={selectedConcept}
    onDraftPresenceChange={handleDraftPresence}
    onSuggestionAction={handleChatSuggestionAction}
    knownSlugs={chatKnownSlugs}
    knownRelations={chatKnownRelations}
    presentationIntent={routeState.askBusinessFlow ? 'business-flow' : null}
    presentationRequest={routeState.askBusinessFlow ? businessFlowRequest : null}
    onPresentationVisibilityChange={setAcpPresentationVisible}
    onHoverSlug={handleChatHoverSlug}
    onTurnActivityChange={tellMapTurn}
    onSessionTold={(told) => followSession({ agentId: `map:${gitVaultPath}:${acpRuntime.id}`, agentName: acpRuntime.label, runtimeId: acpRuntime.id, folder: gitVaultPath }, told)}
    {...(checkKey ? askReports : firstMapReports)}
    onMapIntent={handleAcpMapIntent}
    onOntologyRelationPreviewChange={setAcpRelationPreview}
    onWorkReceipt={handleAcpWorkReceipt}
    captureTaskBaseline={captureTaskBaseline}
    meaningTransitionContext={vault.handle ? { handle: vault.handle, fileHandles: vault.fileHandles, writable: vault.status === 'loaded' } : undefined}
    // The workbench owns the one close button and the `h2` context label, so the
    // panel repeats neither.
    onTurnStarted={turnStarted}
    />
  ) : null;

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
          resizeHandle={
            <AcpChatResizeHandle width={chatWidth.width} onWidth={chatWidth.setWidth} onCommit={chatWidth.commitWidth} />
          }
          prefillRequest={preparedRequest}
          takesFocusOnOpen={takesFocusOnOpen}
          putAway={conversationPutAway}
          draftStore={draftStore}
        />
      </SilentSuspense>
    </ErrorBoundary>
    {/* The user's own coding agent, sharing the key branch's slot; it stands beside the map, never
       over it. */}
    {gitVaultPath ? (
      <div
        ref={dockFrameRef}
        data-agent-dock-frame="true"
        data-right-dock={acpDockFrameOpen || chatMounted ? "chat" : undefined}
        style={{
          width: acpDockFrameOpen ? `${chatWidth.width}px` : "0px",
          ...agentDockReflowStyle("width"),
        }}
        onTransitionEnd={(event) => {
          if (event.target !== event.currentTarget || event.propertyName !== "width") return;
          // Layout claims space before the session launches, so ACP boot cannot interrupt finished
          // motion.
          if (!acpDockFrameOpen || acpChatOpen) return;
          startAcpSession();
        }}
        className="relative min-h-0 shrink-0 overflow-hidden bg-[color:var(--color-canvas)]"
      >
        {runtimeChatOpen || chatMounted ? (
          <Surface
            open={acpDockFrameOpen}
            as="aside"
            motion="overlay"
            // Mount and open are separate so the exit animation runs. A running turn stays mounted
            // behind the closed dock; an idle panel unmounts on exit.
            onExited={() => { if (acpTurnStartedAtRef.current === null) { setChatMounted(false); setSurfaceHeld(false); } }}
            data-agent-dock-surface="inset"
            data-toast-wall="right"
            style={{
              width: `calc(${chatWidth.width}px - var(--chrome-inset))`,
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
                conversationLabel={fixConversation?.branch ?? (checkedSubject && tGray('draftContext', { subject: checkedSubject }))}
                contextLabel={edgePanelModel?.sentence ?? selectedOntologyNode?.display ?? selectedOntologyNode?.title ?? tWorkbench('wholeProject')}
                contextKind={edgePanelModel ? null : selectedOntologyNode?.kind ?? null}
                open={acpDockFrameOpen}
                onClose={() => { fixConversation?.hide(); closeVaultAgent(); }}
                conversation={acpRuntime && gitVaultPath && fixConversation ? (
                  <FixConversationPanel
                    key={fixConversation.conversation.key}
                    fix={fixConversation}
                    runtime={acpRuntime}
                    mcpServers={acpMcpServers}
                    sessionEnabled={acpChatOpen}
                    onTurnActivityChange={handleAcpTurnActivityChange}
                  />
                ) : acpRuntime && gitVaultPath ? <>
                  {investigationRefused?<p role="status" className="mb-2 text-caption text-[color:var(--color-text-secondary)]">{tGray('continuation.refused')}</p>:null}
                  {mapConversation}
                </> : undefined}
              />
            </ErrorBoundary>
          </Surface>
        ) : null}
      </div>
    ) : null}
    {acpRuntime && gitVaultPath ? checksOutOfSight.map((check) => (
      <div key={check.conversation.key} hidden data-testid="map-fix-check">
        <FixConversationPanel fix={check} runtime={acpRuntime} mcpServers={acpMcpServers} sessionEnabled putAway onTurnActivityChange={handleAcpTurnActivityChange} />
      </div>
    )) : null}
    {checkGoesOn && !acpDockFrameOpen && !dockHolds ? <div hidden data-testid="map-check-conversation">{mapConversation}</div> : null}
  </>);
}
