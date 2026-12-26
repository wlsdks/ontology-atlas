import type { VaultAgentPrefill } from "../../model/agent/agent-chat-door";
import type { useAcpRuntimeController } from "../../model/agent/use-acp-runtime-controller";
import type { useHomeWorkbenchController } from "../../model/use-home-workbench-controller";
import type { useFirstMapRun } from "../../model/agent/use-first-map-run";
import type { useTopologyAgentActivity } from "../../model/agent/use-topology-agent-activity";
import type { useTopologyAgentOrchestration } from "../../model/agent/use-topology-agent-orchestration";
import type { useTopologyTurnCapture } from "../../model/agent/use-topology-turn-capture";
import type { PanelQuestionSeat } from "../../model/map-features/use-panel-question";
import type { useTopologyAuthoring } from "../../model/authoring/use-topology-authoring";
import type { useTopologyCanvasFocus } from "../../model/use-topology-canvas-focus";
import type { useTopologyNavigationActions } from "../../model/use-topology-navigation-actions";
import type { useTopologyPreferences } from "../../model/use-topology-preferences";
import type { useTopologyVaultReadModel } from "../../model/use-topology-vault-read-model";

import { resolveNodeAgentTarget } from "@/entities/knowledge-graph";
import { AGENT_DOCK_INSET_SURFACE_CLASS, Surface, WidgetErrorFallback } from "@/shared/ui";
import { ErrorBoundary } from "@/shared/ui/fallbacks/error-boundary";
import { DESTINATION_ADDRESS } from "@/shared/config/destinations";
import { AcpChatPanel, AcpChatResizeHandle, DOCK_SETTLE_FALLBACK_MS, mapConversationKey, settleRequest, useSayNotSent } from "@/widgets/acp-chat-panel";
import { AnalysisWorkbench } from "@/widgets/analysis-workbench";
import { VaultAgentPanel } from "@/widgets/vault-agent-panel";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { SilentSuspense } from "@/shared/ui/fallbacks/silent-suspense";
import { subjectSuggestions } from "@/features/acp-session";
import type { AgentDockHost } from "@/shared/ui/agent-dock/agent-connection-identity";
import { deadline } from "@/shared/lib/scheduling/delays";
import { createChatDraftStore } from "@/shared/lib/agent-chat/chat-drafts";
import { reportChatDraftPresence, type ChatDraftPresence } from "../../model/agent/chat-draft-presence";
import { useMapRequestsGivenBack } from "../../model/agent/use-map-requests-given-back";
import { followSession } from "../../model/agent/agent-marks/use-agent-work";
import { moruTold } from "../../model/moru/moru-told";
import { focusAnswererPicker } from "../../model/agent/answerer-focus";
import { directAnswererValue } from "@/shared/ui/agent-dock/answerer-picker";
import type { AcpTurnActivity } from "@/features/acp-session";
import { useFixChecksUnderWay, useShownFixConversation } from "@/features/workarounds-fix";
import { FixConversationPanel } from "./FixConversationPanel";

/** The name the map's own conversation reports its turn under. */
const MAP_CONVERSATION = "map";
/** The panel's way out, `--agent-panel-reflow-duration`, and a frame over it. */
const DOCK_EXIT_MS = 280;

interface TopologyAgentDockProps {
  /** What the Map's start screen hears of the turn that makes the first map. */
  firstMapReports: ReturnType<typeof useFirstMapRun>["reports"];
  /** The question asked from a listed feature's panel, and whether that panel is open. */
  panelQuestion?: PanelQuestionSeat;
  panelOpen?: boolean;
  /** Moru, whom the panel folds into; null while he is off the screen. */
  host?: AgentDockHost | null;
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
    | "questionBasis"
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
  firstMapReports, panelQuestion, panelOpen = false, host = null, vaultAgentPrefill: incomingPrefill, chatSuggestions, routeState, topologyVaultReadModel, topologyPreferences,
  topologyAgentOrchestration, topologyNavigationActions, homeWorkbenchController, acpRuntimeController,
  topologyAgentActivity, topologyTurnCapture, topologyAuthoring, topologyCanvasFocus
}: TopologyAgentDockProps) {
  const sayNotSent=useSayNotSent();
  const fixConversation = useShownFixConversation();
  const fixChecks = useFixChecksUnderWay();
  const [questionRefused,setQuestionRefused]=useState<string|null>(null);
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
    setAgentOpeningRequest, acpRuntime, acpRuntimes, chooseAcpRuntime, setAcpPresentationVisible,questionBasis
  } = acpRuntimeController;
  const { acpTurnStartedAtRef, acpMcpServers, handleAcpTurnActivityChange, handleAcpWorkReceipt } = topologyAgentActivity;
  const tellMapTurn = useCallback((activity: AcpTurnActivity | null) => handleAcpTurnActivityChange(MAP_CONVERSATION, activity), [handleAcpTurnActivityChange]);
  const { meaningAnalysisContext, analysisCapture, captureTaskBaseline } = topologyTurnCapture;
  const { edgePanelModel, setAcpRelationPreview } = topologyAuthoring;
  const draftStore = useMemo(() => createChatDraftStore(gitVaultPath && `map:${gitVaultPath}`), [gitVaultPath]);
  const preparedRequest = vaultAgentPrefill ?? askPrefill;
  const draftContextKey=JSON.stringify([gitVaultPath,vaultAgentPrefill?.nonce,questionBasis?.nonce]);
  const [draftContext,setDraftContext]=useState<ChatDraftPresence>(null);
  const handleDraftPresence = useMemo(
    () => reportChatDraftPresence.bind(null, draftStore, draftContextKey, setDraftContext),
    [draftContextKey, draftStore],
  );
  const isDraftKept=draftContext?.key!==draftContextKey||!draftContext.retired;
  const preparedContext=vaultAgentPrefill?.context?.vaultPath===gitVaultPath && isDraftKept ? vaultAgentPrefill?.context : null;
  const askedAbout=(questionBasis?.vaultPath===gitVaultPath && isDraftKept?questionBasis:null) ?? preparedContext ?? null;
  const selectedName = selectedOntologyNode?.display ?? selectedOntologyNode?.title ?? null;
  const checkedSubject = askedAbout?.label ?? null;
  const composerSubject = checkedSubject ?? (edgePanelModel ? null : selectedName);
  const subjectRef = selectedOntologyNode ? resolveNodeAgentTarget(selectedOntologyNode).ref ?? selectedOntologyNode.id : null;
  // A question about a checked gap names its own subject, so the selected concept is not told beside it.
  const selectedConcept = useMemo(
    () => checkedSubject === null && composerSubject && subjectRef && selectedName ? { slug: subjectRef, label: selectedName } : null,
    [checkedSubject, composerSubject, selectedName, subjectRef],
  );
  const dockSuggestions = useMemo(
    // The slug sent is the selected concept's, so the name shown is too, whatever a panel asks about.
    () => composerSubject && subjectRef && selectedName ? subjectSuggestions({ slug: subjectRef, label: selectedName }) : chatSuggestions,
    [chatSuggestions, composerSubject, selectedName, subjectRef],
  );
  const { chatKnownSlugs, chatKnownRelations, handleChatHoverSlug } = topologyCanvasFocus;
  const keepsConversation = !(questionBasis?.vaultPath === gitVaultPath && questionBasis.sourceRoot);
  // The session starts once the panel has come in, so its boot never interrupts the motion; where nothing moves it starts now.
  const dockFrameRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!acpDockFrameOpen || acpChatOpen) return;
    const comingIn = dockFrameRef.current?.querySelector('[data-agent-dock-surface]')?.getAnimations?.()
      .find((animation) => animation.playState === 'running' && !('animationName' in animation));
    if (!comingIn) {
      startAcpSession();
      return;
    }
    const withdraw = deadline(startAcpSession, DOCK_SETTLE_FALLBACK_MS);
    comingIn.addEventListener('finish', startAcpSession);
    return () => {
      withdraw();
      comingIn.removeEventListener('finish', startAcpSession);
    };
  }, [acpDockFrameOpen, acpChatOpen, startAcpSession]);

  /*
   * A question asked from a feature's panel keeps one conversation under a key of its own: it
   * answers in a seat nobody sees while the dock is closed, and moves to the dock when that opens.
   */
  const questionKey = acpRuntime && gitVaultPath && panelQuestion && questionBasis?.vaultPath === gitVaultPath && questionBasis.nonce === panelQuestion.nonce
    ? `map-question:${gitVaultPath}:${questionBasis.sourceRoot ?? ''}:${acpRuntime.id}`
    : null;
  const askReports = questionKey ? panelQuestion?.reports : undefined;
  const { onTurnStarted: captureTurn } = analysisCapture;
  const turnStarted = useCallback<typeof captureTurn>((start) => {
    askReports?.onTurnStarted(start);
    return captureTurn(start);
  }, [askReports, captureTurn]);
  useMapRequestsGivenBack({
    vaultRoot: gitVaultPath, runtimeId: acpRuntime?.id ?? null, checkKey: questionKey, checkLabel: questionBasis?.label ?? null, fixKey: fixConversation?.conversation.key ?? null,
    request: agentOpeningRequest, setRequest: setAgentOpeningRequest, onCheckGivenBack: panelQuestion?.refuse,
  });
  /** Held through the dock's opening too, which stops the other conversations' session while its width moves. */
  const questionGoesOn = questionKey !== null && (panelOpen || panelQuestion?.run?.state === 'running');
  /** The dock's surface still holds its conversation: open, closing, or behind the map with a turn running. */
  const [surfaceHeld, setSurfaceHeld] = useState(acpDockFrameOpen);
  if (acpDockFrameOpen && !surfaceHeld) setSurfaceHeld(true);
  const dockHolds = surfaceHeld && (runtimeChatOpen || chatMounted);
  /** A check runs on while the dock shows something else, such as the conversation of the fix it checks. */
  const checksOutOfSight = fixChecks.filter(({ conversation }) => !(runtimeChatOpen || chatMounted) || conversation.key !== fixConversation?.conversation.key);
  const mapConversation = acpRuntime && gitVaultPath ? (
    <AcpChatPanel
    // A session is bound to one process, so changing the runtime rebuilds the panel.
    key={questionKey ?? `${gitVaultPath}:${acpRuntime.id}:${questionBasis?.vaultPath===gitVaultPath?questionBasis.sourceRoot??'':''}`}
    keepKey={questionKey ?? mapConversationKey(gitVaultPath, acpRuntime.id)}
    kept={questionKey !== null || keepsConversation}
    parksTurns={questionKey ? 'chosen' : undefined}
    runtimeId={acpRuntime.id}
    runtimeLabel={acpRuntime.label}
    runtimes={acpRuntimes}
    onRuntimeChange={chooseAcpRuntime}
    directAnswerers={directAnswerers}
    onChooseDirect={(provider) => chooseAnswerer(directAnswererValue(provider))}
    vaultRoot={gitVaultPath}
    askDoor={DESTINATION_ADDRESS.map}
    mcpServers={acpMcpServers}
    sessionEnabled={acpChatOpen || questionGoesOn}
    resumeLatest
    prefillRequest={preparedRequest}
    isBoxElsewhere={keyChatOpen}
    openingRequest={agentOpeningRequest}
    requestScopeKey={JSON.stringify([gitVaultPath, 'meaning'])}
    draftStore={draftStore}
    onOpeningRequestSent={(nonce) => {
      settleRequest(nonce);
      // Kept past its send, so the tool the person picks while it runs can take it over.
      setAgentOpeningRequest((current) => current?.nonce === nonce && (!keepsConversation || current.investigation) ? null : current);
      setQuestionRefused(null);
    }}
    onOpeningRequestRejected={(nonce) => {settleRequest(nonce);setAgentOpeningRequest((current) => current?.nonce === nonce ? null : current);setQuestionRefused(questionBasis?.refused??null);panelQuestion?.refuse(nonce);if(questionKey)sayNotSent(questionBasis?.label);}}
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
    onSessionTold={(told) => {
      followSession({ agentId: `map:${gitVaultPath}:${acpRuntime.id}`, agentName: acpRuntime.label, runtimeId: acpRuntime.id, folder: gitVaultPath }, told);
      moruTold.hear(gitVaultPath, told);
    }}
    dockHost={host}
    {...(questionKey ? askReports : firstMapReports)}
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
          host={host}
          draftStore={draftStore}
        />
      </SilentSuspense>
    </ErrorBoundary>
    {/* The user's own coding agent, sharing the key branch's slot; it lies over
       the map's right end and slides there (`use-dock-move.ts`). */}
    {gitVaultPath ? (
      <div
        ref={dockFrameRef}
        data-agent-dock-frame="true"
        data-right-dock={acpDockFrameOpen || chatMounted ? "chat" : undefined}
        data-dock-frame={acpDockFrameOpen ? "open" : "closed"}
        style={{ width: acpDockFrameOpen ? `${chatWidth.width}px` : "0px" }}
        className="relative z-20 min-h-0 shrink-0"
      >
        {runtimeChatOpen || chatMounted ? (
          <Surface
            open={acpDockFrameOpen}
            as="aside"
            motion="overlay"
            exitMs={DOCK_EXIT_MS}
            // Mount and open are separate so the exit animation runs. A running turn stays mounted
            // behind the closed dock; an idle panel unmounts on exit.
            onExited={() => { if (acpTurnStartedAtRef.current === null) { setChatMounted(false); setSurfaceHeld(false); } }}
            data-agent-dock-surface="inset"
            data-toast-wall="right"
            style={{
              width: `calc(${chatWidth.width}px - var(--chrome-inset))`,
            }}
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
                returnFocusSelector={'[data-testid="moru"], [data-testid="topology-vault-agent-toggle"]'}
                fold={host && { label: host.foldLabel, onFold: () => { fixConversation?.hide(); host.onFold(); } }}
                context={meaningAnalysisContext}
                capture={analysisCapture}
                conversationLabel={fixConversation?.branch ?? askedAbout?.title}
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
                  {questionRefused?<p role="status" className="mb-2 text-caption text-[color:var(--color-text-secondary)]">{questionRefused}</p>:null}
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
    {questionGoesOn && !acpDockFrameOpen && !dockHolds ? <div hidden data-testid="map-check-conversation">{mapConversation}</div> : null}
  </>);
}
