import { resolveNodeAgentTarget } from "@/entities/knowledge-graph";
import { AGENT_DOCK_INSET_SURFACE_CLASS, Surface, WidgetErrorFallback } from "@/shared/ui";
import { ErrorBoundary } from "@/shared/ui/fallbacks/error-boundary";
import { AcpChatPanel, AcpChatResizeHandle, DOCK_SETTLE_FALLBACK_MS, mapConversationKey, settleRequest, useSayNotSent } from "@/widgets/acp-chat-panel";
import { AnalysisWorkbench } from "@/widgets/analysis-workbench";
import { VaultAgentPanel } from "@/widgets/vault-agent-panel";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useTranslations } from "use-intl";
import type { AgentDockHost } from "@/shared/ui/agent-dock/agent-connection-identity";
import { SilentSuspense } from "@/shared/ui/fallbacks/silent-suspense";
import { subjectSuggestions, type AcpTurnActivity } from "@/features/acp-session";
import { agentChatDoor, hasSameValues, useTalkRequestsGivenBack, type FolderTalk, type TalkDoors, type TalkOffer, type TalkRuntimes } from "@/widgets/acp-chat-panel";
import { focusWhenDrawn } from "@/shared/lib/focus-intent/focus-when-drawn";
import { deadline } from "@/shared/lib/scheduling/delays";
import { createChatDraftStore } from "@/shared/lib/agent-chat/chat-drafts";
import { directAnswererValue } from "@/shared/ui/agent-dock/answerer-picker";
import { reportChatDraftPresence, type ChatDraftPresence } from "./chat-draft-presence";
import { focusAnswererPicker } from "./answerer-focus";
import { useFirstWords } from "./use-first-words";
import { moruTold } from "./moru/moru-told";

/** The name the app's own talk reports its turn under. */
const APP_TALK = "map";
/** The panel's way out, `--agent-panel-reflow-duration`, and a frame over it. */
const DOCK_EXIT_MS = 280;
const WAITS_IN_OPEN_DOCK = '[data-dock-frame="open"] [data-waits-for-person]';
const BOX_IN_OPEN_DOCK = '[data-dock-frame="open"] [data-message-box] textarea:not(:disabled)';

interface TalkSeatProps {
  offer: TalkOffer;
  doors: Pick<TalkDoors, "acpDockFrameOpen" | "acpChatOpen" | "vaultAgentOpen">;
  runtimes: Pick<
    TalkRuntimes,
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
  >;
  isOnShow: boolean;
  /** Moru, whom the panel folds into; null while he is off. */
  host: AgentDockHost | null;
  /** Which arrival of a screen this is: a prepared request ends with the one it came on. */
  visit: number;
}

const readsCodeOf = ({ basis, folder }: TalkOffer) => (basis?.vaultPath === folder ? basis?.sourceRoot || null : null);

/** What the seat holds is the screen's own: it ends, or runs on by itself, once its screen has gone. */
export const leavesWithScreen = (offer: TalkOffer) => offer.own !== null || offer.asked !== null || readsCodeOf(offer) !== null;

/**
 * The app's one talk and its frame, over the right end of whichever screen offers it a place. Behind
 * another screen it stays as it was drawn, unseen and out of reach, and nothing in it is built again.
 */
export const TalkSeat = memo(function TalkSeat({ offer, doors, runtimes, isOnShow, host, visit }: TalkSeatProps) {
  const {
    folder, vault, insight, chosenConcept, chosenRelation, askPrefill, basis, asked, own,
    hasEntered, enter, entries, counts, usesRuntime, directAnswerers, codingAgentAnswerers, chooseAnswerer, answererFocus,
    returnedOnItsOwn, onHoverSlug, onSuggestionAction, mcpServers, tellTurn, onTurnStarted, reports,
  } = offer;
  const { acpDockFrameOpen, acpChatOpen } = doors;
  const { runtime: runtimeChatOpen, key: keyChatOpen } = agentChatDoor({
    hasRuntime: usesRuntime, runtimeOpen: acpChatOpen, keyOpen: doors.vaultAgentOpen, hasAskIntent: Boolean(askPrefill),
  });
  const t = useTranslations("topology.widgetError");
  const tWorkbench = useTranslations("analysisWorkbench");
  const tTalk = useTranslations("acpChat.folderTalk");
  const sayNotSent=useSayNotSent();
  const [questionRefused,setQuestionRefused]=useState<string|null>(null);
  const vaultAgentPrefill = offer.prefill?.context && offer.prefill.context.vaultPath !== folder ? null : offer.prefill;
  // A dock opened by the picker gives focus to its picker, not to its usual first control.
  const takesFocusOnOpen = !returnedOnItsOwn && answererFocus === null;
  useLayoutEffect(() => {
    if (!answererFocus) return undefined;
    return focusAnswererPicker(answererFocus.dock);
  }, [answererFocus]);
  const answerers = useMemo(
    () => ({ codingAgents: codingAgentAnswerers, direct: directAnswerers, onChoose: chooseAnswerer }),
    [codingAgentAnswerers, directAnswerers, chooseAnswerer],
  );
  const {
    chatMounted, chatWidth, startAcpSession, setChatMounted, agentOpeningRequest,
    setAgentOpeningRequest, acpRuntime, acpRuntimes, chooseAcpRuntime, setAcpPresentationVisible,
  } = runtimes;
  const tellOwnTurn = useCallback((activity: AcpTurnActivity | null) => tellTurn(APP_TALK, activity), [tellTurn]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a new store for each visit
  const draftStore = useMemo(() => createChatDraftStore(folder && `map:${folder}`), [folder, visit]);
  const preparedRequest = vaultAgentPrefill ?? askPrefill;
  const draftContextKey=JSON.stringify([folder,vaultAgentPrefill?.nonce,basis?.nonce]);
  const [draftContext,setDraftContext]=useState<ChatDraftPresence>(null);
  const handleDraftPresence = useMemo(
    () => reportChatDraftPresence.bind(null, draftStore, draftContextKey, setDraftContext),
    [draftContextKey, draftStore],
  );
  const isDraftKept=draftContext?.key!==draftContextKey||!draftContext.retired;
  const preparedContext=vaultAgentPrefill?.context?.vaultPath===folder && isDraftKept ? vaultAgentPrefill?.context : null;
  const askedAbout=(basis?.vaultPath===folder && isDraftKept?basis:null) ?? preparedContext ?? null;
  const selectedName = chosenConcept?.display ?? chosenConcept?.title ?? null;
  const checkedSubject = askedAbout?.label ?? null;
  const composerSubject = checkedSubject ?? (chosenRelation ? null : selectedName);
  const subjectRef = chosenConcept ? resolveNodeAgentTarget(chosenConcept).ref ?? chosenConcept.id : null;
  // A question about a checked gap names its own subject, so the selected concept is not told beside it.
  const selectedConcept = useMemo(
    () => checkedSubject === null && composerSubject && subjectRef && selectedName ? { slug: subjectRef, label: selectedName } : null,
    [checkedSubject, composerSubject, selectedName, subjectRef],
  );
  const dockSuggestions = useMemo(
    // The slug sent is the selected concept's, so the name shown is too, whatever a panel asks about.
    () => composerSubject && subjectRef && selectedName ? subjectSuggestions({ slug: subjectRef, label: selectedName }) : offer.suggestions,
    [offer.suggestions, composerSubject, selectedName, subjectRef],
  );
  const codeRead = readsCodeOf(offer);
  const keepsConversation = codeRead === null;
  const words = useFirstWords(counts, selectedConcept?.label ?? null);
  /** A request on its way and a conversation asked for by name need the agent as much as the person's own step in. */
  const needsAgent = hasEntered || agentOpeningRequest !== null || own !== null || asked !== null || answererFocus?.dock === "runtime";
  const folderTalk = useMemo<FolderTalk>(() => ({ isAsleep: !acpChatOpen && !needsAgent, enter, words }), [acpChatOpen, enter, needsAgent, words]);
  const seatRef = useRef<HTMLDivElement | null>(null);
  const enteredAt = useRef(entries);
  useEffect(() => {
    const isAnotherEntry = entries > enteredAt.current;
    enteredAt.current = entries;
    const seat = seatRef.current;
    if (!isAnotherEntry || !seat) return undefined;
    return focusWhenDrawn(seat, () => {
      const target = seat.querySelector<HTMLElement>(WAITS_IN_OPEN_DOCK) ?? seat.querySelector<HTMLElement>(BOX_IN_OPEN_DOCK);
      target?.focus({ preventScroll: true });
      return target !== null && document.activeElement === target;
    });
  }, [entries]);
  // The session starts once the panel has come in, so its boot never interrupts the motion; where nothing moves it starts now.
  const dockFrameRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!acpDockFrameOpen || acpChatOpen || !needsAgent) return;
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
  }, [acpDockFrameOpen, acpChatOpen, needsAgent, startAcpSession]);

  /*
   * A question a screen asked beside the talk keeps one conversation under a key of its own: it
   * answers in a seat nobody sees while the dock is closed, and moves to the dock when that opens.
   */
  const questionKey = asked?.key ?? null;
  const askReports = asked?.reports;
  const turnStarted = useCallback<typeof onTurnStarted>((start) => {
    askReports?.onTurnStarted?.(start);
    return onTurnStarted(start);
  }, [askReports, onTurnStarted]);
  useTalkRequestsGivenBack({
    vaultRoot: folder, runtimeId: acpRuntime?.id ?? null, asked, ownKey: own?.key ?? null,
    request: agentOpeningRequest, setRequest: setAgentOpeningRequest,
  });
  /** Held through the dock's opening too, which stops the other conversations' session while its width moves. */
  const questionGoesOn = asked?.goesOn ?? false;
  /** The dock's surface still holds its conversation: open, closing, or closed with a turn running. */
  const [surfaceHeld, setSurfaceHeld] = useState(acpDockFrameOpen);
  if (acpDockFrameOpen && !surfaceHeld) setSurfaceHeld(true);
  const dockHolds = surfaceHeld && (runtimeChatOpen || chatMounted);
  const conversation = acpRuntime && folder ? (
    <AcpChatPanel
    // A session is bound to one process, so changing the runtime rebuilds the panel.
    key={questionKey ?? `${folder}:${acpRuntime.id}:${codeRead ?? ''}`}
    keepKey={questionKey ?? mapConversationKey(folder, acpRuntime.id)}
    kept={questionKey !== null || keepsConversation}
    parksTurns={questionKey ? 'chosen' : undefined}
    runtimeId={acpRuntime.id}
    runtimeLabel={acpRuntime.label}
    runtimes={acpRuntimes}
    onRuntimeChange={chooseAcpRuntime}
    directAnswerers={directAnswerers}
    onChooseDirect={(provider) => chooseAnswerer(directAnswererValue(provider))}
    vaultRoot={folder}
    isBehind={!isOnShow}
    isScreenOnShow={offer.isScreenOnShow}
    askDoor={offer.door}
    mcpServers={mcpServers}
    sessionEnabled={acpChatOpen || questionGoesOn}
    resumeLatest
    prefillRequest={preparedRequest}
    isBoxElsewhere={keyChatOpen}
    openingRequest={agentOpeningRequest}
    requestScopeKey={JSON.stringify([folder, 'meaning'])}
    draftStore={draftStore}
    onOpeningRequestSent={(nonce) => {
      settleRequest(nonce);
      // Kept past its send, so the tool the person picks while it runs can take it over.
      setAgentOpeningRequest((current) => current?.nonce === nonce && (!keepsConversation || current.investigation) ? null : current);
      setQuestionRefused(null);
    }}
    onOpeningRequestRejected={(nonce) => {settleRequest(nonce);setAgentOpeningRequest((current) => current?.nonce === nonce ? null : current);setQuestionRefused(basis?.refused??null);asked?.refuse(nonce);if(questionKey)sayNotSent(basis?.label);}}
    suggestions={dockSuggestions}
    composerSubject={composerSubject}
    selectedConcept={selectedConcept}
    onDraftPresenceChange={handleDraftPresence}
    onSuggestionAction={onSuggestionAction}
    knownSlugs={offer.knownSlugs}
    knownRelations={offer.knownRelations}
    presentationIntent={offer.presentation !== null ? 'business-flow' : null}
    presentationRequest={offer.presentation}
    onPresentationVisibilityChange={setAcpPresentationVisible}
    onHoverSlug={onHoverSlug}
    onTurnActivityChange={tellOwnTurn}
    onSessionTold={(told) => {
      moruTold.hear(folder, told);
      offer.onSessionTold(told, folder, acpRuntime);
    }}
    dockHost={host}
    folderTalk={questionKey ? null : folderTalk}
    isInAppTalk
    {...(questionKey ? askReports : reports)}
    onMapIntent={offer.onMapIntent}
    onOntologyRelationPreviewChange={offer.onRelationPreview}
    onWorkReceipt={offer.onWorkReceipt}
    captureTaskBaseline={offer.captureTaskBaseline}
    meaningTransitionContext={vault.handle ? { handle: vault.handle, fileHandles: vault.fileHandles, writable: vault.status === 'loaded' } : undefined}
    // The workbench owns the one close button and the `h2` context label, so the
    // panel repeats neither.
    onTurnStarted={turnStarted}
    />
  ) : null;

  return (
    <div
      ref={seatRef}
      data-app-talk=""
      // Behind another screen it is one of the conversations nobody sees, whatever it goes on with.
      data-kept-agent-parking={isOnShow ? undefined : ""}
      inert={!isOnShow}
      aria-hidden={isOnShow ? undefined : true}
      style={{ "--agent-panel-width": `${chatWidth.width}px` } as CSSProperties}
      className={`absolute inset-y-0 right-0 flex ${isOnShow ? "" : "invisible opacity-0"}`}
    >
    <ErrorBoundary
      fallback={({ error, reset }) => (
        <WidgetErrorFallback
          error={error}
          onReset={reset}
          title={t('panelTitle')}
          body={t('body')}
          retryLabel={t('retry')}
          className="m-2 w-[320px] shrink-0"
        />
      )}
    >
      <SilentSuspense>
        <VaultAgentPanel
          // Never while the coding-agent branch holds the panel, or a URL request raises a second
          // one.
          open={keyChatOpen}
          onClose={offer.close}
          vaultPath={folder}
          provider={offer.directProvider}
          localEndpoint={offer.localEndpoint}
          answerers={answerers}
          insight={insight}
          manifest={vault.manifest}
          screenContext={offer.screenContext}
          subjectTitle={chosenRelation ? null : chosenConcept?.display ?? chosenConcept?.title ?? null}
          onFocusNode={offer.onSelect}
          onHoverSlug={onHoverSlug}
          onOpenFolder={() => void vault.open()}
          onConnectSource={() => onSuggestionAction({ kind: 'connectSource', params: {} })}
          resizeHandle={
            <AcpChatResizeHandle width={chatWidth.width} onWidth={chatWidth.setWidth} onCommit={chatWidth.commitWidth} />
          }
          prefillRequest={preparedRequest}
          takesFocusOnOpen={takesFocusOnOpen}
          putAway={offer.putAway}
          host={host}
          folderTalk={{ words, hasEntered, enter, isLooking: offer.isLookingForAgent }}
          draftStore={draftStore}
        />
      </SilentSuspense>
    </ErrorBoundary>
    {/* The user's own coding agent, sharing the key branch's slot; it lies over
       the screen's right end and slides there (`moru/use-panel-move.ts`). */}
    {folder ? (
      <div
        ref={dockFrameRef}
        data-agent-dock-frame="true"
        data-right-dock={isOnShow && (acpDockFrameOpen || chatMounted) ? "chat" : undefined}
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
            onExited={() => { if (!offer.isTurnRunning()) { setChatMounted(false); setSurfaceHeld(false); } }}
            data-agent-dock-surface="inset"
            data-toast-wall={isOnShow ? "right" : undefined}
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
                  title={t('panelTitle')}
                  body={t('body')}
                  retryLabel={t('retry')}
                  className="min-h-0 flex-1"
                />
              )}
            >
              <AnalysisWorkbench
                takesFocusOnOpen={takesFocusOnOpen}
                returnFocusSelector={'[data-testid="moru"], [data-testid="moru-tile"], [data-testid="topology-vault-agent-toggle"]'}
                fold={host && { label: host.foldLabel, onFold: host.onFold }}
                context={offer.captureContext}
                capture={{ state: offer.captureState, setState: offer.setCaptureState }}
                title={own?.label ?? askedAbout?.title ?? tTalk('title')}
                contextLabel={chosenRelation ?? chosenConcept?.display ?? chosenConcept?.title ?? tWorkbench('wholeProject')}
                open={acpDockFrameOpen}
                onClose={() => { own?.hide(); offer.close(); }}
                conversation={acpRuntime && folder && own ? own.panel : acpRuntime && folder ? <>
                  {questionRefused?<p role="status" className="mb-2 text-caption text-[color:var(--color-text-secondary)]">{questionRefused}</p>:null}
                  {conversation}
                </> : undefined}
              />
            </ErrorBoundary>
          </Surface>
        ) : null}
      </div>
    ) : null}
    {offer.outOfSight}
    {questionGoesOn && !acpDockFrameOpen && !dockHolds ? <div hidden data-testid="map-check-conversation">{conversation}</div> : null}
    </div>
  );
}, (before, after) => (!before.isOnShow && !after.isOnShow) || hasSameValues(before, after));
