import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'use-intl';

import { usePublishChatWait } from '@/shared/lib/agent-chat/chat-waits';
import { spelledOutInProse } from '@/shared/lib/agent-chat/spelled-out';
import { ChangedThisConversation } from '@/features/agent-undo';
import { undoneFiles } from '@/shared/lib/agent-undo';
import { AnswererChoice, NO_MODEL_NAMED, failedRequest, chatWaitKeyOf, isFirstQuestion, isSendableSuggestion, markOfRuntime, nextStepsBesideCodeToMap, pickAhead, readsOnly, isPlainStartFailure, readTalkTrouble, runningAnswerOf, runningResponder, slashQuery, talkProgramOf, VAULT_MCP_SERVER_NAME, usePickedAhead, type ChatSuggestion, type PickedOfAgent, type StaysFor } from '@/features/agent-talk';
import { MacHandOff, MacHandRecord, MacHandSteps, MacHandStrip, usePublishHandTalk } from '@/features/mac-hand';
import { commandKey } from '@/shared/lib/keyboard/command-key';
import { useAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';
import { chatSendKey } from '@/shared/lib/preferences/agent-default-preferences';
import { ANSWER_FIRST, isAnswerFirst, isTurnOpen, MessagesUnderWay } from '@/features/talk-box';
import { folderMappingRun, isMappingActive, useMappingSessions, useMappingStage, workRuns, type TurnWorkReport } from '@/features/work-run';
import { useGrantedVaultFiles } from '@/entities/vault-session';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { MOTION } from '@/shared/motion';
import { useChatOnChosenAccount } from '../model/chat-on-chosen-account';
import { turnRunsAway } from '../model/kept-panels';
import type { UnsentWords } from '../model/stray-words';
import { useCommandLeft } from '../model/use-command-left';
import { useLeaveConversation } from '../model/use-leave-conversation';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { Surface } from '@/shared/ui';

import { useTaskMeaningReview } from '../model/use-task-meaning-review';
import {
  mayOpenRunRequest,
  useFolderMappingFigures,
  useMappingRun,
  type MappingFiguresReader,
  type MappingRunDriver,
} from '../model/use-mapping-run';
import { giveBack, together } from '@/shared/lib/agent-chat/message-box';
import { useMessageBox } from '@/shared/lib/agent-chat/use-message-box';
import { useTranscriptFollow } from '@/shared/lib/agent-chat/use-transcript-follow';
import { turnRequestOf } from '../model/turn-request';
import { askSummaryOf } from '../model/ask-summary';
import { splitAppRequest } from './request-parts';
import { turnActivity, type TurnActivity } from './turn-activity';
import { ComposerInput } from './chat-panel/composer/ComposerInput';
import { ChatActions, ChoicesRow, ComposerFooter } from './chat-panel/composer/ComposerFooter';
import { CommandLeftLine, SeatedDetailDisclosure, TurnProgressLine, TurnSilentNotice } from './chat-panel/composer/composer-notices';
import { ErrorCard } from './chat-panel/ErrorCard';
import { MacHandAskSlot } from './chat-panel/mac-hand/MacHandAskSlot';
import { useMacHandTalk } from './chat-panel/mac-hand/use-mac-hand-talk';
import { HistoryPopover } from './chat-panel/HistoryPopover';
import { LeaveConversationQuestion } from './chat-panel/LeaveConversationQuestion';
import { PermissionSlot } from './chat-panel/permission/PermissionSlot';
import { isAllowOnceDisabled } from './chat-panel/permission/allow-once-gate';
import { PresentationSurface } from './chat-panel/PresentationSurface';
import { TranscriptOffers } from './chat-panel/transcript-pane/TranscriptOffers';
import { ChatTranscriptPane, chatTranscriptMask } from '@/shared/ui/agent-dock/chat-transcript-pane';
import { CHAT_COMPOSER_CARD_CLASS } from '@/shared/ui/agent-dock/chat-composer-card';
import { focusMessageField } from '@/shared/ui/agent-dock/focus-message-field';
import { WordsAside } from '@/shared/ui/agent-dock/words-aside';
import { AgentConnectionIdentity } from '@/shared/ui/agent-dock/agent-connection-identity';
import { StepReader } from './chat-panel/talk/step-reader';
import { TranscriptRows } from './chat-panel/transcript-pane/TranscriptRows';
import { turnTailOf } from './chat-panel/turn/turn-tail';
import { TurnTail } from './transcript/TurnTail';
import { TurnThoughts } from './transcript/TurnThoughts';
import { ConnectStoppedState, EmptyState, FolderHeldState, StartingState } from './chat-panel/transcript-pane/transcript-states';
import { MappingRunRow } from './chat-panel/mapping-run/MappingRunRow';
import { MappingRunRequests, numberedRequests, useRequestLine } from './chat-panel/mapping-run/MappingRunRequests';
import { MappingRunRequestsDialog, type RunRequestItem } from './chat-panel/mapping-run/MappingRunRequestsDialog';
import { groupRunConversations, isRunRequestText, requestWithoutCount, useRequestOpenings, type HistoryRow } from '../model/mapping-run-history';
import type { AgentTalkPanelProps, TalkTurnRequest, HeldRequest } from './chat-panel/chat-panel-props';
import { useHistoryMenu } from './chat-panel/composer/use-composer-menus';
import { useComposerSizing } from '@/shared/lib/agent-chat/use-composer-sizing';
import { filesInLine, planSubmit, saysNothing } from './chat-panel/composer/outgoing-request';
import { useHeldRequest } from './chat-panel/composer/use-held-request';
import { useOpeningRequest } from './chat-panel/composer/use-opening-request';
import { usePermissionReview } from './chat-panel/permission/use-permission-review';
import { panelNameOf } from '../model/panel-name';
import { usePanelTalk } from '../model/use-panel-talk';
import { CommandSheet } from '@/shared/ui/agent-dock/command-sheet';
import { FileSheet } from '@/shared/ui/agent-dock/file-sheet';
import { useBoxKeys } from './chat-panel/composer/use-box-keys';
import { useCommandList } from './chat-panel/composer/use-command-list';
import { useFileList } from './chat-panel/composer/use-file-list';
import { CommandsNotice, NeedsTerminalNotice, TalkNotice, ToolsLeftOutNotice, WholeWordsNotice } from './chat-panel/talk/TalkNotice';
import { TalkTerminal } from './chat-panel/talk/TalkTerminal';
import { useFirstQuestion } from './chat-panel/talk/use-first-question';
import { useShownTerminal } from './chat-panel/talk/use-shown-terminal';
import { useTalkUnderWay } from './chat-panel/talk/use-talk-under-way';
import { TRANSCRIPT_STOP_CLASS } from './transcript/notice-class';
import { PastTalks } from './chat-panel/folder-talk/PastTalks';
import { StartFailedLine } from './chat-panel/folder-talk/StartFailedLine';
import { useKeptTalk } from './chat-panel/folder-talk/use-kept-talk';
import { useSeenStarting } from './chat-panel/folder-talk/use-seen-starting';
import { cn } from '@/shared/lib/cn';
import { HeadWords, TalkSentence } from '@/shared/ui/agent-dock/talk-head';
import { FirstWords } from '@/shared/ui/agent-dock/first-words';
import { usePresentation } from './chat-panel/use-presentation';
import { useRelationPreview } from './chat-panel/permission/use-relation-preview';
import { useTranscriptModel } from './chat-panel/transcript-pane/use-transcript-model';
import { useTranscriptSignals } from './chat-panel/transcript-pane/use-transcript-signals';
import { useTurnCapture } from './chat-panel/turn/use-turn-capture';
import { useSessionStart } from './chat-panel/use-session-start';
import { useTurnReports } from './chat-panel/turn/use-turn-reports';
import { useTurnHandover } from './chat-panel/turn/use-turn-handover';
import { usePersonTurns } from './chat-panel/turn/use-person-turns';
import {
  displayStatusOf,
  isAwaitingAnswer,
  isTextArriving,
  isTurnStillWanted,
  stoppedTurnOf,
  turnClockPhaseOf,
} from './chat-panel/turn/turn-state';
import { useTellsOfSignIn } from './chat-panel/use-tells-of-sign-in';
import { useReturnedQuestion } from './chat-panel/composer/use-returned-question';
import { useTurnClock, useTurnSilence } from './chat-panel/turn/use-turn-timing';
import { useTurnEnd } from './chat-panel/turn/use-turn-end';

/**
 * The body's own props: `mapsTheRest` rides in the kept props, so the keeper's parked copy still
 * drives a run its seat started.
 */
export interface AgentTalkPanelBodyProps extends AgentTalkPanelProps {
  mapsTheRest?: boolean;
  /** Its screen was left with nothing to wait for, so its agent ends unless a command it started runs. */
  leftAtRest?: boolean;
  isFolderWanted?: boolean;
  /** Its agent ended unasked, and a command that agent had started ended with it or, where that is not `known`, may have. */
  onWorkEnded?: (known: boolean) => void;
  /** Takes the words that waited for an agent which Atlas ended; `false` leaves them to the composer here. */
  onWordsUnsent?: (held: HeldRequest) => boolean;
  /** Hears the agent program start and end, and why it stays once its screen was left at rest. */
  onAgentUpChange?: (up: boolean, staysFor: StaysFor | null, isRejoining: boolean, leftNothing: boolean) => void;
  /** The opening request a failed or stopped start left unsent on screen; null once the agent is starting again. */
  onOpeningRequestStuck?: (nonce: number | null) => void;
  /** What the person typed while the agent starts, until it goes out or back to the composer; `takeBack` drops it. */
  onTypedRequestChange?: (held: HeldRequest | null, takeBack?: () => void) => void;
  /** It went out, or the panel put it back in its composer itself. */
  onTypedRequestSettled?: () => void;
  /** The person stopped the connection the opening request waits on; `over` once they start something else instead. */
  onStoppedRequest?: (nonce: number, over?: boolean) => void;
  /** Typed requests another panel of this dock could not send, for this composer; each stays in the list until it is there. */
  handedRequests?: readonly UnsentWords[];
  dropHandedRequests?: (inBox: readonly HeldRequest[]) => void;
}

const STARTS_AGAIN_ON_SEND: ReadonlySet<string> = new Set(['folderLeft', 'talkOpen']);

/** What a conversation has under way before its terminal is heard. */
const NOTHING_SENT = { sending: null, stands: 'no-turn' } as const;

const NO_SUGGESTIONS: readonly ChatSuggestion[] = [];

/** Folders whose row the person shortened to one line; until the app quits, as nothing of a run is persisted. */
const collapsedMappingFolders = new Set<string>();

/** The reader before the map conversation's row mounts: no project line can be read yet. */
const NO_FIGURES: MappingFiguresReader = { widest: async () => null, project: async () => null };

const folderNameOf = (folder: string) => folder.split(/[\\/]/).filter(Boolean).at(-1) ?? folder;

export function AgentTalkPanelBody({
  runtimeId,
  runtimeLabel: adapterLabel,
  vaultRoot,
  beforeComposer = null,
  emptyNote = null,
  systemPromptAppendix = null,
  noticeActions = null,
  mcpServers,
  sessionEnabled = true,
  resumeLatest,
  resumeFirst,
  job = null,
  putAway = false,
  sendsLeftWords = false,
  leftAtRest,
  isFolderWanted,
  onWorkEnded,
  onWordsUnsent,
  onAgentUpChange,
  runtimes = [],
  onRuntimeChange,
  directAnswerers = [],
  onChooseDirect,
  prefillRequest,
  openingRequest,
  requestScopeKey,
  draftStore,
  isBoxElsewhere = false,
  onOpeningRequestSent,
  onOpeningRequestRejected,
  onOpeningRequestUnsent,
  onOpeningRequestStuck,
  onTypedRequestChange,
  onTypedRequestSettled,
  onStoppedRequest,
  handedRequests,
  dropHandedRequests,
  suggestions = [],
  onSuggestionAction,
  knownSlugs,
  knownRelations,
  answerFold = null,
  presentationIntent = null,
  presentationRequest = null,
  contextLabel = null,
  composerSubject = null,
  selectedConcept = null,
  onDraftPresenceChange,
  onPresentationOpenMap,
  onPresentationVisibilityChange,
  onHoverSlug,
  onTurnActivityChange,
  onTurnToolActivityChange,
  onSessionTold,
  headSlot,
  headWordsSlot,
  folderTalk = null,
  onTerminalToolObservation,
  onMapIntent,
  onOntologyRelationPreviewChange,
  onWorkReceipt,
  onTurnStarted,
  onTurnStopChange,
  turnReadOnly,
  turnOutlivesScreen,
  asksEachWrite,
  turnAsksEachWrite,
  isOutsidePlace,
  parksTurns,
  folderBusy = null,
  awaitedBy = null,
  onTurnWorkChange,
  turnSilenceLimitMs,
  captureTaskBaseline,
  meaningTransitionContext,
  onBusyChange,
  mapsTheRest = false,
  askDoor,
  fixId = null,
  onTurnEnded,
}: AgentTalkPanelBodyProps) {
  const runtimeLabel = panelNameOf(runtimeId, adapterLabel);
  const t = useTranslations('agentTalk');
  const sendKey = chatSendKey.use();
  const tHand = useTranslations('macHandTalk');
  const reducedMotion = usePrefersReducedMotion();
  const runTurnStartRef = useRef<MappingRunDriver['observeTurnStart'] | null>(null);
  const takeLineBackRef = useRef<(texts: readonly string[]) => void>(() => {});
  const {
    meaningTransitions,
    captureWorkReceipt,
    openingScopeMismatch,
    liveOpeningRequest,
    observedTerminalToolIdsRef,
    emitTerminalTool,
    captureTurnStart,
  } = useTurnCapture({
    runtimeId,
    vaultRoot,
    fixId,
    sessionEnabled,
    putAway,
    requestScopeKey,
    openingRequest,
    meaningTransitionContext,
    onWorkReceipt,
    onTurnStarted,
    onOpeningRequestSent,
    onTerminalToolObservation,
    runTurnStartRef,
  });
  /** Kept for a second try of the same request. Once the person changes it, it is theirs. */
  const readOnlyRequestsRef = useRef(new Set<string>());
  const isReadOnlyTurn = useCallback<NonNullable<typeof turnReadOnly>>(
    (turn) => readOnlyRequestsRef.current.has(turn.text) || turnReadOnly?.(turn) === true,
    [turnReadOnly],
  );
  // Read as a request goes: the run that sends it is driven below, by this very session.
  const isMapping = useCallback(() => {
    const run = mapsTheRest && vaultRoot ? folderMappingRun(workRuns.read(), vaultRoot) : null;
    return run !== null && isMappingActive(run);
  }, [mapsTheRest, vaultRoot]);
  const {
    status,
    lastTurnUpdateAt,
    sessionId,
    isUp,
    talk,
    staysFor,
    leftNothing,
    events,
    activeTurnReadOnly,
    activeTurnOutlivesScreen,
    turnStopping,
    error,
    failedAgain,
    pending,
    approvedOntologyWrite,
    sessions,
    sessionsUnreadable,
    choices,
    reportedPlan,
    writesWithoutCard,
    chooseModel,
    chooseEffort,
    chooseMode,
    start,
    readKeptTalk,
    showKeptTalk,
    send,
    sendInvestigation,
    stopTurn: stopSessionTurn,
    stop,
    leftRunning,
    readStep,
    commandRuns,
    commands,
    switchSession,
    reopen,
    retry,
    restOn,
  } = usePanelTalk({
    runtimeId,
    vaultRoot,
    mcpServers,
    approvalSettleMs: reducedMotion ? 0 : MOTION.settle.duration * 1000,
    resumeLatest,
    resumeFirst: resumeFirst?.sessionId ?? null,
    job,
    putAway,
    sendsLeftWords,
    leftAtRest,
    isFolderWanted,
    onWorkEnded,
    onWaitingUnsent: (texts) => takeLineBackRef.current(texts),
    onWorkReceipt: captureWorkReceipt,
    onTurnStarted: captureTurnStart,
    captureTaskBaseline,
    undoableTurns: true,
    turnReadOnly: isReadOnlyTurn,
    turnOutlivesScreen,
    asksEachWrite,
    turnAsksEachWrite,
    isOutsidePlace,
    systemPromptAppendix,
    rememberChoices: true,
    fixId,
    // A fix and a job being taught are held to files, whatever the person said of their apps.
    mayHaveHand: fixId === null && job === null,
    isHandWithheld: isMapping,
    folderHeld: folderBusy !== null,
  });
  useTurnEnd({ status, events, stopping: turnStopping, onTurnEnded });
  const agentUp = isUp && status !== 'starting';
  const isRejoining = talk.isRejoining;
  useEffect(() => {
    onAgentUpChange?.(agentUp, staysFor, isRejoining, leftNothing);
  }, [agentUp, isRejoining, leftNothing, onAgentUpChange, staysFor]);

  const [connectStopped, setConnectStopped] = useState(false);
  // Mirrored so the start effects see it without re-running, which would race New chat's own start.
  const connectStoppedRef = useRef(false);
  const markConnectStopped = useCallback((stopped: boolean) => {
    connectStoppedRef.current = stopped;
    setConnectStopped(stopped);
  }, []);
  const taskMeaningReview = useTaskMeaningReview({
    pending,
    runtimeId,
    vaultRoot,
    captureTaskBaseline,
    events,
    onMeaningDecision: meaningTransitions.saveDecision,
  });
  const { previewRequestKey, activePreviewIndex, setPreviewSelection } = useRelationPreview({
    pending,
    approvedOntologyWrite,
    onOntologyRelationPreviewChange,
  });
  useTurnReports({
    status,
    events,
    pending,
    sessionId,
    error,
    knownSlugs,
    observedTerminalToolIdsRef,
    emitTerminalTool,
    onTurnActivityChange,
    onTurnToolActivityChange,
    onSessionTold,
    onMapIntent,
  });

  const trouble = error ? readTalkTrouble(error) : null;
  const startsAgainOnSend = status === 'error' && trouble !== null && STARTS_AGAIN_ON_SEND.has(trouble.kind);
  const canChooseAnotherTool = runtimes.length > 1 && Boolean(onRuntimeChange);
  const failed = useMemo(() => (error && !talk.isTerminalRefused ? failedRequest(events, error) : null), [error, events, talk.isTerminalRefused]);

  const { box, arrivals, setBox, setDraft, seat, takeBack: takeWordsBack } = useMessageBox({
    draftStore, prefillRequest, split: splitAppRequest, shownAt: isBoxElsewhere ? null : '',
  });
  const { draft, request: seatedRequest } = box;
  const seatedRequestWaiting = seatedRequest !== null;

  /** What was sent while the agent worked, as it stood in the box. */
  const lineRef = useRef<Pick<HeldRequest, 'text' | 'lead' | 'request' | 'undone'>[]>([]);
  useLayoutEffect(() => {
    takeLineBackRef.current = (texts) => {
      const written = texts.map((text) => lineRef.current.findLast((sent) => sent.text === text) ?? { text, lead: text, request: null });
      lineRef.current = [];
      for (const { undone } of written) if (undone) undoneFiles.note(undone);
      const lead = together(...written.map((sent) => sent.lead));
      const held: HeldRequest = { text: lead, lead, request: written.find(({ request }) => request)?.request ?? null, runtimeId, vaultRoot };
      if (!onWordsUnsent?.(held)) setBox((now) => giveBack(now, held.lead, held.request));
    };
  });
  const giveWordsBack = useCallback((words: string) => setBox((now) => giveBack(now, words, null)), [setBox]);
  const { shownTerminal, isTurnedTo, isTerminalComing, showTerminal, hideTerminal } = useShownTerminal(talk);
  const underWay = useTalkUnderWay({ talk, sessionId, onWordsBack: giveWordsBack, onOpenTerminal: showTerminal });

  const { historyOpen, setHistoryOpen, historyListRef, historyEdge, measureHistoryEdges } =
    useHistoryMenu({ sessionCount: sessions.length });

  const [presentationOpen, setPresentationOpen] = useState(false);
  const [presentationSceneIndex, setPresentationSceneIndex] = useState(0);

  const [composerFocused, setComposerFocused] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const transcriptContentRef = useRef<HTMLDivElement | null>(null);
  const transcriptFollow = useTranscriptFollow({
    scrollerRef: listRef,
    contentRef: transcriptContentRef,
    reducedMotion,
  });
  const [transcriptScrolled, setTranscriptScrolled] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const mirrorRef = useRef<HTMLTextAreaElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);

  const draftPresent = draft.trim() !== '';
  // Its host reads the box again too when a request came or went beside words of the person's.
  useEffect(() => {
    onDraftPresenceChange?.(draftPresent);
  }, [draftPresent, seatedRequest, onDraftPresenceChange]);
  useEffect(() => () => onDraftPresenceChange?.(false), [onDraftPresenceChange]);
  useReturnedQuestion({ failed: isBoxElsewhere ? null : failed, draft, setBox });

  const {
    pendingHeld,
    pendingHeldChangeSet,
    pendingForCard,
    setDeferredPermission,
    livePendingRef,
    permissionDeferred,
    declinedToolIds,
    composerFocusRequest,
    requestComposerFocus,
    strayKey,
    moveToComposer,
    answerHold,
    requestCorrection,
    answerElsewhere,
    isOpenHere,
    dropPending,
  } = usePermissionReview({ pending, inputRef, setDraft, t });

  const leaveTerminal = useCallback(() => {
    hideTerminal();
    moveToComposer();
  }, [hideTerminal, moveToComposer]);
  /* A terminal that goes by itself, once the program goes on, takes the keyboard with it. */
  const stoodTerminal = useRef(shownTerminal);
  useEffect(() => {
    const hasGone = stoodTerminal.current !== null && shownTerminal === null;
    stoodTerminal.current = shownTerminal;
    if (hasGone && !putAway && document.activeElement === document.body) moveToComposer();
  }, [moveToComposer, putAway, shownTerminal]);

  /* The map conversation's offer to map the rest of the code is the one next step while it shows. */
  const [codeLeftToMap, setCodeLeftToMap] = useState(false);
  const offeredSuggestions = useMemo(() => nextStepsBesideCodeToMap(suggestions, codeLeftToMap), [codeLeftToMap, suggestions]);
  const {
    nextSteps,
    postTurnNextSteps,
    setNextStepsDismissed,
    cancelledWaitTurnId,
    setCancelledWaitTurnId,
    sendAsPerson,
  } = usePersonTurns({
    events,
    suggestions: offeredSuggestions,
    send,
    setPresentationOpen,
    onPresentationVisibilityChange,
  });

  const displayStatus = displayStatusOf(connectStopped, status);
  const connecting = displayStatus === 'starting';
  const { heldRequest, goingRequest, isBackInBox, setHeldRequest, sendRequest, sendHeldRequest, returnHeld, giveUp } = useHeldRequest({
    runtimeId,
    vaultRoot,
    status,
    connectStopped,
    setBox,
    sendAsPerson,
    setNextStepsDismissed,
    onTypedRequestChange,
    onTypedRequestSettled,
    isBoxElsewhere,
    handedRequests: isBoxElsewhere ? undefined : handedRequests,
    dropHandedRequests,
  });

  const { restartedOpeningNonceRef, openingNonce, openingWaiting } = useOpeningRequest({
    openingRequest,
    openingScopeMismatch,
    runtimeId,
    vaultRoot,
    liveOpeningRequest,
    status,
    pending,
    send,
    sendInvestigation,
    reopen,
    appWritten: fixId !== null,
    connectStoppedRef,
    markConnectStopped,
    setHistoryOpen,
    onOpeningRequestSent,
    onOpeningRequestRejected,
    onOpeningRequestUnsent,
    onOpeningRequestStuck,
    folderHeld: folderBusy !== null,
    heldRequest,
    sendHeldRequest,
    onOpeningTakesTurn: giveUp,
  });

  /** The request waits in sight for an agent that starts, or starts again, or for another conversation of the folder to end. */
  const holdRequest = useCallback((request: Pick<HeldRequest, 'text' | 'lead' | 'request' | 'undone'>) => {
    returnHeld();
    setHeldRequest({ ...request, runtimeId, vaultRoot });
  }, [returnHeld, runtimeId, setHeldRequest, vaultRoot]);
  const waitingLead = (heldRequest ?? goingRequest)?.lead ?? null;
  const mustWait = folderBusy !== null && status !== 'thinking';

  const chooseSuggestion = (suggestion: ChatSuggestion, allowAppAction: boolean) => {
    if (allowAppAction && onSuggestionAction?.(suggestion)) return;
    const request = t(`suggest.${suggestion.kind}.prompt`, suggestion.params);
    if (readsOnly(suggestion)) readOnlyRequestsRef.current.add(request);
    // A row whose slug fails the shape is read by the person before anything leaves.
    if (!isSendableSuggestion(suggestion)) {
      seat(request);
      inputRef.current?.focus();
      return;
    }
    if (goingRequest) return;
    if (mustWait) {
      holdRequest({ text: request, lead: request, request: null });
      return;
    }
    if (status !== 'ready') return;
    sendRequest({ text: request, lead: request, request: null });
  };
  /** Another conversation than the one on screen: what waited on that one is not sent here. */
  const startOver = () => {
    giveUp();
    if (connectStoppedRef.current && openingNonce !== null) onStoppedRequest?.(openingNonce, true);
    markConnectStopped(false);
  };
  const startOverRef = useLatestRef(startOver);
  useSessionStart({ sessionEnabled, resumeFirst, connectStoppedRef, startOverRef, start, restOn });

  const tryAgain = () => {
    setHistoryOpen(false);
    markConnectStopped(false);
    void retry();
  };

  useEscapeLayer({ open: historyOpen && !putAway, onEscape: () => setHistoryOpen(false) });

  const { follow: followTranscript, restore: restoreTranscript } = transcriptFollow;
  const { lastUserEventIndex, showPostTurnSuggestions, postTurnSuggestionsHeld } =
    useTranscriptSignals({
      events,
      status,
      pending,
      error,
      draft,
      suggestions: postTurnNextSteps,
      followTranscript,
      restoreTranscript,
    });

  useComposerSizing({ draft, inputRef, mirrorRef, panelRef, composerFocusRequest });
  /* A request the app wrote for the person waits to be read and sent, so the caret goes to it. */
  useEffect(() => {
    if (arrivals > 0) requestComposerFocus();
  }, [arrivals, requestComposerFocus]);

  /* Picked in another agent's chat: the person goes on writing here. */
  const pickedAhead = usePickedAhead(putAway && !sendsLeftWords ? null : vaultRoot, runtimeId);
  const isJustPicked = !putAway && pickedAhead.of !== null;
  useEffect(() => {
    if (isJustPicked) requestComposerFocus();
  }, [isJustPicked, requestComposerFocus]);

  /** The program takes a message up after the turn that runs. */
  const queues = talk.terminal !== null && folderBusy === null && !turnStopping;
  const isBeforeTurn = status === 'thinking' && !(talk.view && isTurnOpen(talk.view));
  /** A second press would hold the words that came back in the place of the request the first one held, or send them after it, unfinished. */
  const doReturnedWordsWait = box.isReturned && (heldRequest !== null || isBeforeTurn);
  const [isEnterRefused, setIsEnterRefused] = useState(false);
  if (isEnterRefused && pending === null) setIsEnterRefused(false);
  const awayNeeds = shownTerminal === null ? talk.needs : null;
  const lastNotice = isEnterRefused ? ANSWER_FIRST : underWay.state.notice;
  // The line that offers the terminal says it already.
  const talkNotice = awayNeeds !== null && isAnswerFirst(lastNotice) ? null : lastNotice;
  const submitText = useCallback((words: string) => {
    if (pending !== null && words.trim() !== '') return setIsEnterRefused(true);
    if (doReturnedWordsWait || goingRequest || (status === 'thinking' && (!queues || pending !== null))) return;
    const files = sessionId === null ? [] : undoneFiles.in(sessionId);
    const plan = planSubmit({ draft: words, status: status === 'thinking' ? 'ready' : status, connecting: connecting || startsAgainOnSend, mustWait, request: seatedRequest, selected: selectedConcept, undone: files.length > 0 ? t('filesUndone', filesInLine(files)) : null });
    if (!plan) return;
    const undone = plan.tellsUndone && sessionId !== null ? { conversationId: sessionId, files } : null;
    setDraft('');
    if (status === 'thinking') {
      if (undone) undoneFiles.toldOf(undone);
      lineRef.current.push({ text: plan.text, lead: plan.lead, request: seatedRequest, undone });
      void talk.queue(plan.text).then((went) => {
        if (!went && undone) undoneFiles.note(undone);
        if (!went) setBox((now) => giveBack(now, plan.lead, seatedRequest));
      });
      return;
    }
    if (plan.hold) {
      holdRequest({ text: plan.text, lead: plan.lead, request: seatedRequest, undone });
      if (startsAgainOnSend) void retry();
      return;
    }
    sendRequest({ text: plan.text, lead: plan.lead, request: seatedRequest, undone });
  }, [connecting, goingRequest, holdRequest, doReturnedWordsWait, mustWait, pending, queues, retry, seatedRequest, selectedConcept, sendRequest, sessionId, startsAgainOnSend, status, setBox, setDraft, t, talk]);

  const canType = status !== 'exited';
  const submit = useCallback(() => submitText(draft), [draft, submitText]);
  const canList = composerFocused && canType && pending === null;
  const commandList = useCommandList({
    t, program: talk.program, agent: runtimeLabel, runtimeId, folder: vaultRoot, fixId, draft, setDraft, run: submitText, canShow: canList,
  });
  const fileList = useFileList({ t, program: talk.program, folder: vaultRoot, fixId, draft, setDraft, inputRef, canShow: canList });

  const busy = status === 'thinking';
  const lacksModel = trouble?.kind === 'model';
  const { readModels } = talk;
  useEffect(() => {
    if (lacksModel) readModels();
  }, [lacksModel, readModels]);
  /** The one the account refused is none to offer again, also where the program took it by itself. */
  const refusedModel = choices.currentModelId === NO_MODEL_NAMED ? choices.answers?.id : choices.currentModelId;
  const otherModels = lacksModel ? choices.models.filter(({ id }) => id !== NO_MODEL_NAMED && id !== refusedModel) : [];
  /** Another model mends the refusal wherever it is picked, on the card or beside Send. */
  const pickModel = (id: string) => {
    void chooseModel(id).then(() => {
      if (lacksModel) tryAgain();
    });
  };
  const writesUnseen = talk.program === 'codex' && busy && pending === null && talk.terminal !== null && shownTerminal === null;
  useTellsOfSignIn({ runtimeId, isRefused: trouble?.kind === 'auth', busy, isAnswered: error === null && events.at(-1)?.kind === 'agent' });
  const isUnderHead = headSlot !== undefined;
  const canStartTerminal = !busy && folderBusy === null && (displayStatus === 'ready' || displayStatus === 'error' || displayStatus === 'exited');
  const chatActions = (className?: string) => (
    <ChatActions
      t={t}
      terminal={{ isShown: shownTerminal !== null, isComing: isTerminalComing, onTurn: shownTerminal !== null ? leaveTerminal : talk.terminal !== null || canStartTerminal ? showTerminal : null }}
      hasHistory={sessions.length > 0 || sessionsUnreadable}
      historyOpen={historyOpen}
      onToggleHistory={() => setHistoryOpen((open) => !open)}
      isStarting={connecting}
      onNewChat={newChat}
      className={className}
    />
  );
  const choicesRow = <ChoicesRow t={t} choices={choices} busy={busy} onChooseMode={(value) => void chooseMode(value)} />;

  const lastUserEventId = lastUserEventIndex >= 0 ? (events[lastUserEventIndex]?.id ?? null) : null;
  const askBeforeEveryWrite = useAskBeforeEveryWrite();
  const macHand = useMacHandTalk({
    canHave: talkProgramOf(runtimeId) === 'claude-code' && fixId === null && job === null,
    hand: talk.hand,
    sessionId, events, busy, status,
    isHeld: pending !== null || folderBusy !== null || goingRequest !== null,
    lastUserEventId, send, onWordsBack: giveWordsBack,
  });
  /** An open request of the agent, or an app it wants to use: either way the turn waits for the person. */
  const waitsForPerson = pending !== null || macHand.ask !== null;
  const awaitingAnswer = isAwaitingAnswer(busy, waitsForPerson);
  // The person may be in another app or screen while the agent waits on this card. The app's own list
  // reads what the card asks and where it stands; a notification still names only the agent and folder.
  const asked = lastUserEventIndex >= 0 ? events[lastUserEventIndex] : null;
  const askedAs = asked?.kind === 'user' && asked.id === pending?.origin?.turn?.userEventId ? asked.shown : undefined;
  const askSummary = pending ? askSummaryOf(pending, vaultRoot, askedAs) : null;
  // Running answers in place only what its row shows whole, through the card's own answer; the
  // review that holds the card's Allow back holds this one too. The card's own acceptance step
  // exists only for an ontology write, which Running never answers. A turn the keeper would end at
  // the answer, its screen being gone, is answered only there.
  const answerableAway = turnRunsAway(parksTurns, { readOnly: activeTurnReadOnly, outlives: activeTurnOutlivesScreen });
  const isWholeInRow = pending?.request.onlyPerson === undefined;
  const answerOnce = (isAllowHeld: boolean) => !pending || !answerableAway || !isWholeInRow ? { kind: 'openThere' as const } : runningAnswerOf(pending, vaultRoot, isAllowHeld);
  const heldAnswer = answerOnce(isAllowOnceDisabled({
    hasAllowOnceOption: pending?.request.options.some((option) => option.kind === 'allow_once') ?? false,
    acceptingMeaning: false,
    reviewStatus: taskMeaningReview.status,
    executionBlocked: taskMeaningReview.executionBlocked,
  }));
  // A review still being read holds the answer back for a moment: other screens then know what will stand there.
  const isReviewRead = taskMeaningReview.status === 'loading';
  const answerToCome = isReviewRead && !taskMeaningReview.executionBlocked ? answerOnce(false) : heldAnswer;
  const runningAnswer = !pending ? null : answerToCome.kind === 'openThere' || heldAnswer.kind !== 'openThere' ? heldAnswer : { kind: 'openThere' as const, becomes: answerToCome };
  usePublishChatWait(pending && askSummary ? {
    key: chatWaitKeyOf(pending.request, sessionId),
    agent: runtimeLabel || null,
    folderName: vaultRoot ? folderNameOf(vaultRoot) : null,
    folderRoot: vaultRoot,
    ask: { action: askSummary.action, target: askSummary.target, targetIs: askSummary.targetIs, cwd: askSummary.cwd },
    request: askSummary.request,
    door: askDoor ?? null,
    fixId,
    answer: runningAnswer,
  } : null, pending && runningAnswer && runningAnswer.kind !== 'openThere'
    ? runningResponder(pending, { isOpen: isOpenHere, send: answerElsewhere })
    : undefined);
  usePublishHandTalk(macHand.has ? sessionId : null, askDoor ?? null);
  usePublishChatWait(macHand.ask ? {
    key: `mac-hand:${macHand.ask.id}`,
    agent: runtimeLabel || null,
    folderName: vaultRoot ? folderNameOf(vaultRoot) : null,
    folderRoot: vaultRoot,
    ask: { action: 'other', target: spelledOutInProse(macHand.ask.app.name), targetIs: 'title' },
    door: askDoor ?? null,
    answer: { kind: 'openThere' },
  } : null);
  /** Only the person can go on, in the terminal: what passes meanwhile is no work and no silence of the agent. */
  const asksAtFirst = isFirstQuestion(talk.needs);
  const waitsInTerminal = busy && (asksAtFirst || talk.needs === 'asks');
  const firstQuestion = useFirstQuestion({ t, needs: busy ? talk.needs : null, sessionId, vaultRoot, folderName: vaultRoot ? folderNameOf(vaultRoot) : null, door: askDoor ?? null });
  // Nothing of the turn has begun before the first question is answered, so its clock begins after it.
  const clockPhase = asksAtFirst ? null : turnClockPhaseOf(busy, awaitingAnswer);
  const { turnElapsedLabel, turnTookLabel, turnNowMs } = useTurnClock({
    clockPhase, turnId: lastUserEventId, finished: status === 'ready' && error === null, t,
  });

  const canSend = status === 'ready';

  const { turnSilent, silentMinutes } = useTurnSilence({ busy, lastTurnUpdateAt, waitsForPerson: waitsForPerson || waitsInTerminal || macHand.isHeld, status, limitMs: turnSilenceLimitMs });

  const stoppedTurn = stoppedTurnOf({ busy, events, lastUserEventIndex, cancelledWaitTurnId });
  // The tail's box stays under a turn this panel watched run; a reopened conversation has it only for its thoughts.
  const [watchedTurnId, setWatchedTurnId] = useState<string | null>(null);
  if (busy && lastUserEventId !== null && watchedTurnId !== lastUserEventId) setWatchedTurnId(lastUserEventId);
  const textArriving = isTextArriving(lastTurnUpdateAt, turnNowMs);
  const activityNow = () => lastUserEventIndex < 0 ? null : turnActivity(events, lastUserEventIndex, VAULT_MCP_SERVER_NAME, textArriving);
  const runningActivity = busy ? activityNow() : null;
  const stopRequestTurn = () => {
    setCancelledWaitTurnId(events[lastUserEventIndex]?.id ?? null);
    dropPending();
    stopSessionTurn();
  };
  const liveSession = useLatestRef({ draft, error, stopRequestTurn });
  const mappingRequest = pending ? { ...turnRequestOf(pending.request, vaultRoot), waitKey: askSummary ? chatWaitKeyOf(pending.request, sessionId) : null } : null;
  const mappingWork = useMappingWork(
    runningActivity,
    awaitingAnswer,
    mappingRequest,
    vaultRoot,
  );
  const figuresRef = useRef<MappingFiguresReader>(NO_FIGURES);
  const figuresReader = useMemo<MappingFiguresReader>(() => ({
    widest: () => figuresRef.current.widest(),
    project: (project) => figuresRef.current.project(project),
  }), []);
  const grantedFiles = useGrantedVaultFiles();
  const mapping = useMappingRun({
    folder: mapsTheRest ? vaultRoot : null,
    folderName: vaultRoot ? folderNameOf(vaultRoot) : '',
    agent: runtimeLabel,
    session: {
      status,
      waitingForAnswer: pending !== null,
      lastTurnUpdateAt,
      work: mappingWork,
      otherRequestWaiting: waitingLead !== null || openingWaiting,
      send: (text, shown, take) => send(text, shown, undefined, take),
      newConversation: async () => {
        setHistoryOpen(false);
        setPresentationOpen(false);
        startOver();
        await switchSession(null);
      },
      folderFiles: grantedFiles?.fileHandles ?? null,
      folderRoot: grantedFiles ? getTauriVaultRootPath(grantedFiles.root) ?? null : null,
      stopRequest: () => liveSession.current.stopRequestTurn(),
      hasDraft: () => liveSession.current.draft.trim().length > 0,
      usageLimited: () => {
        const { error: lastError } = liveSession.current;
        return lastError !== null && readTalkTrouble(lastError).kind === 'limit';
      },
    },
    figures: figuresReader,
    request: (figures, part) => {
      const share = figures?.share;
      const text = share
        ? t('suggest.mapArea.prompt', share)
        : requestWithoutCount(t('suggest.mapArea.prompt', { mapped: 0, total: 0, percent: 0 }));
      return { text, shown: t('suggest.mapArea.line', { part }) };
    },
  });
  useLayoutEffect(() => {
    runTurnStartRef.current = mapping.observeTurnStart;
  });
  // One run reads as one conversation: its finished requests stand above the one on screen, and History groups them.
  const mappingSessions = useMappingSessions();
  const requestOpenings = useRequestOpenings(historyOpen || events.length === 0);
  /** The agent to go to for a chat of before; `null` for this panel's own. */
  const agentOf = (session: { program?: string } | undefined) => (session?.program === undefined || session.program === talk.program
    ? null : runtimes.find(({ id }) => talkProgramOf(id) === session.program)?.id ?? null);
  /** Without those of an agent that cannot be picked here. */
  const offeredSessions = useMemo(() => {
    const programs = onRuntimeChange ? runtimes.map(({ id }) => talkProgramOf(id)) : [];
    return sessions.filter(({ program }) => program === undefined || program === talk.program || programs.includes(program));
  }, [onRuntimeChange, runtimes, sessions, talk.program]);
  /** Told apart only where the list holds chats of more than one agent. */
  const marks = useMemo(() => {
    const listed = new Set(offeredSessions.map(({ program }) => program));
    return listed.size < 2 ? null : new Map(runtimes.map(({ id }) => [talkProgramOf(id), markOfRuntime(id)]));
  }, [offeredSessions, runtimes]);
  const historyRows = useMemo(
    () => groupRunConversations(offeredSessions, mappingSessions.map((entry) => entry.sessionIds), (title) => isRunRequestText(title, requestOpenings)),
    [mappingSessions, offeredSessions, requestOpenings],
  );
  const liveRequestSession = mapping.run ? mappingSessions.find((entry) => entry.runId === mapping.run?.id)?.sessionIds.at(-1) ?? null : null;
  // A request opened from its line stays on screen until the run sends its next one.
  const [openedRequest, setOpenedRequest] = useState<{ sessionId: string; whileLive: string | null } | null>(null);
  const shownRequestSession = openedRequest && openedRequest.whileLive === liveRequestSession ? openedRequest.sessionId : liveRequestSession;
  const [requestList, setRequestList] = useState<RunRequestItem[] | null>(null);
  const requestLine = useRequestLine();
  const canOpenRequest = mayOpenRunRequest({ driving: mapping.driving, busy, folderBusy: folderBusy !== null, run: mapping.run });
  const turnUnderWay = pending !== null || awaitingAnswer ? 'waiting' : (busy && !turnStopping) || mapping.driving ? 'working' : null;
  const { leaveConversation, question, stay, leave } = useLeaveConversation({ work: turnUnderWay, leftRunning, putAway });
  /** Another tool is another conversation. A turn under way moves with the pick or is said to have ended. */
  const pickRuntime = (picked: string, of: PickedOfAgent) => {
    const goThere = () => {
      if (vaultRoot) pickAhead(vaultRoot, picked, of);
      onRuntimeChange?.(picked);
    };
    if (!agentUp || turnUnderWay !== null) {
      goThere();
      return;
    }
    void leaveConversation((asked) => {
      if (asked) void stop(true);
      goThere();
    });
  };
  /** The chat on screen is already open, so picking it only closes the list it was picked from. Another agent's opens with that agent. */
  const openPastChat = (picked: string, onLeft?: () => void) => {
    setHistoryOpen(false);
    if (picked === (talk.shows ?? sessionId)) return;
    const itsAgent = agentOf(offeredSessions.find((session) => session.sessionId === picked));
    if (itsAgent !== null) {
      pickRuntime(itsAgent, { talk: picked });
      return;
    }
    void leaveConversation((asked) => {
      onLeft?.();
      startOver();
      void switchSession(picked, asked);
    });
  };
  const openPicked = useEffectEvent((picked: string) => {
    pickedAhead.take();
    openPastChat(picked);
  });
  /* A start begins with the chat that was picked; one that already stood, or worked out of sight, moves to it. */
  const pickedTalk = status === 'ready' || status === 'thinking' || status === 'error' ? pickedAhead.of?.talk : undefined;
  useEffect(() => {
    if (pickedTalk !== undefined) openPicked(pickedTalk);
  }, [pickedTalk]);
  const openRequest = (picked: string) => {
    setRequestList(null);
    openPastChat(picked, () => setOpenedRequest({ sessionId: picked, whileLive: liveRequestSession }));
  };
  const listRunRequests = (row: Extract<HistoryRow, { kind: 'run' }>) => {
    setHistoryOpen(false);
    setRequestList(row.sessions.map((session, index) => ({
      key: session.sessionId,
      label: t('mapRun.listItem', { part: index + 1 }),
      at: session.updatedAt,
      sessionId: session.sessionId,
    })));
  };
  const stopTurn = useTurnHandover({
    busy,
    // A run holds its panel and folder between requests too, so a parked panel is kept and another dock waits.
    held: status === 'thinking' || pending !== null || mapping.driving,
    readOnly: activeTurnReadOnly,
    outlives: activeTurnOutlivesScreen || mapping.driving,
    waiting: waitsForPerson,
    stopping: turnStopping,
    request: mappingRequest ?? firstQuestion,
    activity: () => runningActivity ?? activityNow(),
    asking: awaitingAnswer || waitsInTerminal,
    // Any Stop ends the whole run, the composer's included.
    stop: () => macHand.stopFirst(() => (mapping.driving ? mapping.stop() : stopRequestTurn())),
    onTurnWorkChange, onTurnStopChange, onBusyChange,
  });
  const { modes, currentModeId } = choices;
  const takesBoxKey = useBoxKeys({
    events, draft, setDraft,
    isWorking: busy && !waitsForPerson,
    isStopping: turnStopping,
    stop: () => {
      stopTurn();
      // A second tap of the same press would hide the panel once the turn has ended.
      moveToComposer();
    },
    nextMode: busy || modes.length < 2 ? null : () => void chooseMode(modes[(modes.findIndex(({ id }) => id === currentModeId) + 1) % modes.length]!.id),
  });

  const newChat = () => {
    setHistoryOpen(false);
    void leaveConversation((asked) => {
      setPresentationOpen(false);
      startOver();
      void switchSession(null, asked);
      requestComposerFocus();
    });
  };
  useChatOnChosenAccount({
    folder: vaultRoot, isItsPanel: resumeLatest && fixId === null && !putAway && talk.program === 'claude-code',
    opened: talk.shows, isBlank: status === 'ready' && !isRejoining && events.length === 0, newChat,
  });
  const isQuestion = pending ? pending.request.onlyPerson === 'plan' || pending.request.onlyPerson === 'choice' : talk.needs === 'asks' || asksAtFirst;
  const footerStatus = isQuestion ? 'asked' : awaitingAnswer ? 'awaiting' : displayStatus;

  const presentation = usePresentation({
    presentationIntent,
    presentationRequest,
    status,
    events,
    knownSlugs,
    knownRelations,
    lastUserEventIndex,
    presentationOpen,
    setPresentationOpen,
    presentationSceneIndex,
    setPresentationSceneIndex,
    inputRef,
    setHistoryOpen,
    seat,
    onMapIntent,
    onPresentationVisibilityChange,
    t,
  });
  const { presentationVisible } = presentation;

  const historyFade = 'var(--tabbar-edge-fade)';
  const historyMask =
    historyEdge.top && historyEdge.bottom
      ? `linear-gradient(to bottom, transparent 0, black ${historyFade}, black calc(100% - ${historyFade}), transparent 100%)`
      : historyEdge.bottom
        ? `linear-gradient(to bottom, black calc(100% - ${historyFade}), transparent 100%)`
        : historyEdge.top
          ? `linear-gradient(to bottom, transparent 0, black ${historyFade})`
          : undefined;
  const jumpShown = transcriptFollow.jumpVisible && !presentationVisible;
  const transcriptMask = chatTranscriptMask(transcriptScrolled, jumpShown);

  const { transcriptItems, markdownComponents, foldedAnswerIds, thoughts, liveToolIds, leftToolIds, stoppedToolIds } =
    useTranscriptModel({ events, commandsRun: commands.length > 0, error, status, lastUserEventIndex, vaultRoot, stoppedRequestId: cancelledWaitTurnId, knownSlugs, onHoverSlug, answerFold, toldCalls: macHand.toldCalls });
  const tail = turnTailOf({
    busy,
    stillWanted: isTurnStillWanted(lastUserEventId, cancelledWaitTurnId, error),
    awaitingAnswer,
    silent: turnSilent,
    // The hand's steps stand where that line would, and say more.
    callOpen: macHand.steps.length > 0 || [...liveToolIds].some((id) => !declinedToolIds.has(id)),
    answering: runningActivity?.kind === 'answering',
    last: events.at(-1),
    stopped: stoppedTurn,
    isWatched: !canSend || watchedTurnId === lastUserEventId,
    took: turnTookLabel,
  });
  const stands = busy ? (pending === null && !awaitingAnswer ? 'works' : isQuestion ? 'asks' : 'waits') : tail.kind === 'took' ? 'came' : tail.kind === 'stopped' ? 'stopped' : null;
  const tailMounted = tail.kind === 'unanswered' || (lastUserEventId !== null && watchedTurnId === lastUserEventId) || thoughts.lastTurn.length > 0;
  const awaitingToolId = status === 'thinking' ? pending?.request.toolCallId ?? null : null;
  const isStageClear = !connecting && !connectStopped && !folderBusy;
  const emptyStage = events.length === 0 && isStageClear;
  const isUnsaid = events.every((event) => event.kind === 'notice') && isStageClear;
  const isUnbegun = folderTalk !== null && events.length === 0;
  const isAsleep = isUnbegun && folderTalk.isAsleep && status === 'idle';
  const takesUpATalk = resumeLatest || Boolean(resumeFirst) || job !== null;
  const showsWhileHeld = takesUpATalk && folderBusy !== null && events.length === 0 && status === 'idle' && !putAway && !connectStopped;
  useEffect(() => {
    if (showsWhileHeld) showKeptTalk?.();
  }, [showKeptTalk, showsWhileHeld]);
  const isBeforeKeptTalk = useKeptTalk({
    folderTalk, readKeptTalk, beginsBlank: talk.beginsBlank, mayLook: takesUpATalk && events.length === 0 && !putAway && !folderBusy && !connectStopped, hasBegun: events.length > 0 || (status !== 'idle' && status !== 'starting'),
  });
  /** Its first words stay through the start: only a request on its way has more to say. */
  const saysFirstWords = isUnbegun && !isBeforeKeptTalk && !seatedRequestWaiting && !openingWaiting && waitingLead === null && !connectStopped && !folderBusy;
  /** Tried once: a second failure has the full card, with its cause and the check. */
  const isStartFailed = isUnbegun && error !== null && !failedAgain && isPlainStartFailure(error);
  const isStarting = connecting && !isAsleep && !isBeforeKeptTalk;
  const isStartSaid = useSeenStarting(isUnbegun && isStarting);
  const footSays = !isUnbegun || folderBusy || isBeforeKeptTalk ? null
    : isStartFailed && draftPresent ? t('folderTalk.foot.unsent')
      : isStartSaid ? t('folderTalk.foot.starting', { agent: runtimeLabel })
        : isAsleep || connecting ? t('folderTalk.foot.asleep', { agent: runtimeLabel }) : null;
  const mappingOnStage = emptyStage && mapping.run === null;
  const folderWork = folderBusy?.work ? { ...folderBusy, work: folderBusy.work } : null;
  const openingLead = openingWaiting && openingRequest ? openingRequest.shown ?? splitAppRequest(openingRequest.text).lead : null;
  const takeBackHeld = heldRequest ? () => {
    returnHeld();
    requestComposerFocus();
  } : undefined;
  const commandLeft = useCommandLeft(agentUp && !busy && pending === null && !turnStopping && !putAway && folderBusy === null, commandRuns);
  const mappingRow = mapsTheRest && vaultRoot && !isAsleep ? (
    <MapConversationMapping
      folder={vaultRoot}
      mapping={mapping}
      figuresRef={figuresRef}
      writesWithoutCard={writesWithoutCard}
      canStart={!busy && pending === null && !folderBusy && waitingLead === null && !openingWaiting}
      seated={!putAway}
      cardWaits={pending !== null}
      onShownChange={setCodeLeftToMap}
    />
  ) : null;

  const takenBy = macHand.hand?.kind === 'name-taken' ? macHand.hand.file : null;
  const handNote = !macHand.has || macHand.hand?.kind === 'none' ? null
    : takenBy === null ? tHand('note', { runtime: runtimeLabel })
      : `${t('folderTalk.sentence', { agent: runtimeLabel })} ${tHand('noHand', { file: takenBy })}`;
  const whereItGoes = handNote ?? t('folderTalk.sentence', { agent: runtimeLabel });

  const history = (
    <HistoryPopover
      t={t}
      open={historyOpen}
      isUnderHead={isUnderHead}
      rows={historyRows}
      marks={marks}
      unreadable={sessionsUnreadable}
      listRef={historyListRef}
      edge={historyEdge}
      mask={historyMask}
      onMeasure={measureHistoryEdges}
      onPick={openPastChat}
      onPickRun={listRunRequests}
    />
  );
  const answerer = fixId ? (
    <span data-testid="talk-runtime-label" className="hidden min-w-0 truncate px-2 text-label leading-label text-[color:var(--color-text-tertiary)] @min-[286px]/composer:inline">{runtimeLabel}</span>
  ) : (
    <AnswererChoice
      testId="talk-runtime"
      folder={vaultRoot}
      runtimes={onRuntimeChange ? runtimes : []}
      talk={{ runtimeId, label: adapterLabel, opened: talk.shows, choices, chooseModel: pickModel, chooseEffort: (effort) => void chooseEffort(effort) }}
      isBusy={busy}
      leaving={answerableAway ? 'goes-on' : 'ends'}
      direct={onChooseDirect ? directAnswerers : []}
      provider={null}
      onPickAgent={(picked, model) => pickRuntime(picked, { model })}
      onPickDirect={(provider) => onChooseDirect?.(provider)}
      note={whereItGoes}
    />
  );

  return (
    <section
      ref={panelRef}
      data-testid="agent-talk-panel"
      data-talk-status={displayStatus}
      className="relative flex h-full min-h-0 flex-1 flex-col gap-3"
      aria-label={t('ariaLabel', { runtime: runtimeLabel })}
    >
      {headSlot && footSays === null ? createPortal(chatActions(), headSlot) : null}
      {stands === null || !headWordsSlot ? null : (
        <HeadWords
          slot={headWordsSlot}
          words={t(`stands.${stands}`)}
          time={busy ? turnElapsedLabel : tail.kind === 'took' ? t('stands.took', { elapsed: tail.elapsed }) : null}
        />
      )}
      {isUnderHead ? history : null}
      <Surface open={openingScopeMismatch} role="status" className="text-caption text-[color:var(--color-text-secondary)]">
        {t('openingScopeChanged')}
      </Surface>

      {isUnderHead ? null : <AgentConnectionIdentity
        label={t('connection.label')}
        name={runtimeLabel}
        badge={t('connection.badge')}
        note={handNote ?? t('connection.note', { program: runtimeLabel })}
      />}

      {/* What is asked stands right under the work it came from. The work gives way first, however long it is: an even share would leave the question none. */}
      <div className={cn('relative flex min-h-0 flex-col', pending !== null && shownTerminal === null ? 'shrink-[9999]' : 'flex-1')}>
      <ChatTranscriptPane
        listTestId="talk-transcript"
        jumpTestId="talk-jump-latest"
        jumpLabel={t('jumpToLatest')}
        listRef={listRef}
        contentRef={transcriptContentRef}
        jumpShown={jumpShown}
        inert={presentationVisible || shownTerminal !== null}
        mask={transcriptMask}
        onScrolledChange={(scrolled) => setTranscriptScrolled((previous) => (previous === scrolled ? previous : scrolled))}
        onJumpToLatest={() => {
          transcriptFollow.follow();
          requestComposerFocus();
        }}
      >
        {mapsTheRest && mapping.run ? (
          <MappingRunRequests
            finished={mapping.run.finished}
            shownSession={shownRequestSession}
            canOpen={canOpenRequest}
            onOpen={openRequest}
            onOpenAll={() => setRequestList(numberedRequests(mapping.run?.finished ?? []).map((request) => ({
              key: String(request.part),
              label: requestLine(request),
              at: null,
              sessionId: request.sessionId,
            })))}
          />
        ) : null}
        {connectStopped && !folderBusy ? (
          <ConnectStoppedState
            t={t}
            onConnectAgain={() => {
              markConnectStopped(false);
              void start();
            }}
          />
        ) : null}
        {isBeforeKeptTalk ? null : isUnsaid && emptyNote ? (
          <div data-testid="talk-empty" className="agent-panel-stage-swap mt-auto">{emptyNote}</div>
        ) : saysFirstWords ? (
          <>
            <FirstWords
              words={folderTalk.words}
              past={historyRows.length > 0 ? <PastTalks t={t} rows={historyRows} marks={marks} onPick={openPastChat} onPickRun={listRunRequests} /> : null}
              onAsk={(question) => {
                seat(question);
                requestComposerFocus();
                folderTalk.enter();
              }}
            />
            {mappingOnStage && mappingRow ? <div data-testid="talk-stage-next-step">{mappingRow}</div> : null}
          </>
        ) : emptyStage ? (
          <EmptyState
            t={t}
            nextStep={mappingOnStage ? mappingRow : null}
            seatedRequestWaiting={seatedRequestWaiting}
            suggestions={mapping.driving ? NO_SUGGESTIONS : nextSteps}
            canSend={canSend}
            onChoose={(suggestion) => chooseSuggestion(suggestion, true)}
            onDone={() => setNextStepsDismissed(true)}
            onEscape={() => inputRef.current?.focus()}
          />
        ) : null}
        <StepReader value={talk.terminal === null ? null : readStep}>
        <TranscriptRows
          items={transcriptItems}
          busy={busy}
          seen={!putAway && shownTerminal === null && !presentationVisible}
          knownSlugs={knownSlugs}
          onHoverSlug={onHoverSlug}
          markdownComponents={markdownComponents}
          noticeActions={noticeActions}
          liveToolIds={liveToolIds}
          leftToolIds={leftToolIds}
          silent={turnSilent}
          awaitingToolId={awaitingToolId}
          declinedToolIds={declinedToolIds}
          stoppedToolIds={stoppedToolIds}
          thoughts={thoughts}
          answerFold={answerFold}
          foldedAnswerIds={foldedAnswerIds}
          keepPlace={transcriptFollow.keepPlace}
          underTurn={(turnId) => {
            const steps = turnId === lastUserEventId ? macHand.steps : [];
            const records = macHand.records.get(turnId) ?? [];
            if (steps.length + records.length === 0) return null;
            return (
              <>
                {records.map((record) => <MacHandRecord key={record.id} record={record} waiting={macHand.waitingOf(record)} isListAddedTo={macHand.isListAddedTo} onGoOn={macHand.onGoOn} />)}
                {steps.map((work) => <MacHandSteps key={work.app.id} work={work} isNamed={steps.length > 1} />)}
              </>
            );
          }}
        />
        </StepReader>
        {tailMounted && pending === null ? (
          <TurnTail state={tail.kind} live={tail.kind === 'live' ? tail.heading ?? t('work.thinking') : null}>
            {tail.kind === 'stopped' ? (
              <p data-testid="talk-turn-stopped" role="status" className={cn(TRANSCRIPT_STOP_CLASS, 'mr-1.5 min-w-0')}>
                {t(tail.how === 'midway' ? 'stoppedMidway' : 'stoppedBeforeAnswer')}
              </p>
            ) : null}
            {tail.kind === 'unanswered' ? (
              <p data-testid="talk-turn-unanswered" className="mr-1.5 min-w-0 break-keep text-label leading-label text-[color:var(--color-text-tertiary)]">{t('unanswered')}</p>
            ) : null}
            {tail.kind === 'took' && !isUnderHead ? (
              <span data-testid="talk-turn-took" className="mr-1.5 shrink-0 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">
                {t('work.took', { elapsed: tail.elapsed })}
              </span>
            ) : null}
            {thoughts.lastTurn.length > 0 ? (
              <TurnThoughts events={thoughts.lastTurn} knownSlugs={knownSlugs} onHoverSlug={onHoverSlug} markdownComponents={markdownComponents} />
            ) : null}
          </TurnTail>
        ) : null}
        <MessagesUnderWay box={underWay} view={talk.view ?? NOTHING_SENT} rowOf={talk.turnMessage} waiting={talk.waiting} program={talk.program} />
        {/* Under what the conversation already holds, for a stopped agent that comes back keeps its lines. */}
        {folderWork ? (
          <FolderHeldState t={t} busy={folderWork} openingLead={openingLead} heldLead={waitingLead} onTakeBack={takeBackHeld} />
        ) : connecting && !saysFirstWords && !(isBeforeKeptTalk && openingLead === null && waitingLead === null) ? (
          <StartingState
            t={t}
            // First requests, for a conversation that has none yet; an agent that comes back goes on under its lines.
            suggestions={mapping.driving || events.length > 0 ? NO_SUGGESTIONS : offeredSuggestions}
            seatedRequestWaiting={seatedRequestWaiting}
            openingLead={openingLead}
            heldLead={waitingLead}
            onTakeBack={takeBackHeld}
          />
        ) : null}
        <TranscriptOffers
          t={t}
          presentation={presentation}
          showPostTurnSuggestions={showPostTurnSuggestions}
          postTurnSuggestionsHeld={postTurnSuggestionsHeld}
          canSend={canSend}
          onChooseSuggestion={(suggestion) => chooseSuggestion(suggestion, false)}
          onDoneWithSuggestions={() => setNextStepsDismissed(true)}
          onEscapeSuggestions={() => inputRef.current?.focus()}
        />
      </ChatTranscriptPane>
      {shownTerminal !== null ? <TalkTerminal t={t} terminal={shownTerminal} needs={talk.needs} isCommand={talk.command !== null} isTurnedTo={isTurnedTo} onBack={leaveTerminal} /> : null}
      </div>

      {isStartFailed ? (
        <StartFailedLine
          t={t}
          runtimeLabel={runtimeLabel}
          onRetry={() => {
            tryAgain();
            requestComposerFocus();
          }}
        />
      ) : error ? (
        <ErrorCard
          t={t}
          error={error}
          trouble={trouble}
          folder={vaultRoot}
          fix={fixId ?? null}
          opened={talk.shows}
          canChooseAnotherTool={canChooseAnotherTool}
          failedAgain={failedAgain}
          begun={failed?.begun === true}
          areWordsBack={isBackInBox}
          onNewChat={newChat}
          onHereToo={talk.goOnHereToo}
          onOpenTerminal={talk.terminal === null ? null : showTerminal}
          models={otherModels}
          onChooseModel={(id) => {
            pickModel(id);
            requestComposerFocus();
          }}
          retryDisabled={displayStatus === 'starting'}
          onRetry={() => {
            tryAgain();
            requestComposerFocus();
          }}
        />
      ) : null}

      <PermissionSlot
        t={t}
        vaultRoot={vaultRoot}
        pending={pending}
        review={{
          pendingHeld,
          pendingForCard,
          pendingHeldChangeSet,
          permissionDeferred,
          answerHold,
          livePendingRef,
          requestCorrection,
        }}
        setDeferredPermission={setDeferredPermission}
        taskReview={taskMeaningReview}
        previewRequestKey={previewRequestKey}
        activePreviewIndex={activePreviewIndex}
        onActiveItemChange={(requestKey, itemIndex) => setPreviewSelection({ requestKey, itemIndex })}
      />

      <MacHandAskSlot ask={pending === null ? macHand.ask : null} asksEachAct={asksEachWrite === true || askBeforeEveryWrite} onAnswered={macHand.onAnswered} />

      {meaningTransitions.terminalSaveFailed ? <p role="status" className="px-3 text-caption text-[color:var(--color-text-secondary)]">{t('permission.taskReview.terminalSaveFailed')}</p> : null}

      <div className="mt-auto flex max-h-2/5 shrink-0 flex-col empty:-mb-3">
        <ChangedThisConversation rootPath={vaultRoot} conversationId={sessionId} turnRunning={busy} />
      </div>

      {mappingOnStage ? null : mappingRow}
      {beforeComposer ? (
        <div data-testid="talk-before-composer" className="flex shrink-0 flex-wrap items-center gap-1 pb-1.5">
          {beforeComposer}
        </div>
      ) : null}
      {awaitedBy === null ? null : <p role="status" data-testid="talk-awaited" className="shrink-0 pb-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('awaitedBy', { agent: awaitedBy })}</p>}
      {isUnderHead && events.length === 0 ? <TalkSentence sentence={whereItGoes} /> : null}
      <div
        data-testid="talk-composer"
        inert={presentationVisible ? true : undefined}
        onMouseDown={focusMessageField}
        className={CHAT_COMPOSER_CARD_CLASS}
      >
        {macHand.work ? (
          <MacHandStrip
            work={macHand.work}
            isListAddedTo={macHand.isListAddedTo}
            isStopping={macHand.isStopping}
            isTurnStopped={macHand.isTurnStopped}
            onStop={() => {
              stopTurn();
              requestComposerFocus();
            }}
            onGoOn={macHand.onGoOn}
          />
        ) : macHand.isOffInTheWay ? <MacHandOff onTurnedOn={requestComposerFocus} /> : null}
        {composerFocused && busy && (!queues || doReturnedWordsWait) && draft.trim().length > 0 ? (
          <p role="status" data-testid="talk-send-waits" className="text-caption text-[color:var(--color-text-tertiary)]">{t('composerWaits')}</p>
        ) : null}

        <WordsAside
          words={box.aside}
          label={t('wordsAside.label')}
          addLabel={t('wordsAside.add')}
          onAdd={() => {
            takeWordsBack();
            requestComposerFocus();
          }}
        />
        {seatedRequest?.detail ? <SeatedDetailDisclosure t={t} detail={seatedRequest.detail} /> : null}
        <ComposerInput
          t={t}
          inputRef={inputRef}
          mirrorRef={mirrorRef}
          draft={draft}
          setDraft={setDraft}
          setComposerFocused={(isFocused) => {
            setComposerFocused(isFocused);
            if (isFocused) folderTalk?.enter();
          }}
          composerSubject={composerSubject}
          queues={busy && queues}
          canType={canType}
          submit={submit}
          strayKey={strayKey}
          commands={commandList}
          files={fileList}
          takesBoxKey={takesBoxKey}
        />
        <CommandSheet {...commandList.sheet} />
        <FileSheet {...fileList.sheet} />

        {shownTerminal === null && !commandList.sheet.open && slashQuery(draft) !== null && !saysNothing(draft) ? <CommandsNotice t={t} isKnown={commandList.isKnown} onOpenTerminal={talk.terminal === null ? null : showTerminal} /> : null}
        {awayNeeds ? <NeedsTerminalNotice t={t} needs={awayNeeds} onOpenTerminal={underWay.openTerminal} /> : null}
        {talkNotice ? <TalkNotice notice={talkNotice} onOpenTerminal={shownTerminal === null ? underWay.openTerminal : null} /> : null}
        {writesUnseen && !awayNeeds && !talkNotice ? <WholeWordsNotice t={t} onOpenTerminal={showTerminal} /> : null}
        <ToolsLeftOutNotice t={t} folder={vaultRoot} />
        {turnSilent ? <TurnSilentNotice t={t} minutes={silentMinutes} /> : null}
        <TurnProgressLine t={t} activity={runningActivity} plan={reportedPlan} />
        {commandLeft ? <CommandLeftLine t={t} commands={commands} onStop={() => void reopen(true)} /> : null}
        <ComposerFooter
          t={t}
          says={footSays}
          contextLabel={contextLabel}
          answerer={answerer}
          choicesRow={choicesRow}
          actions={isUnderHead ? null : chatActions(busy || connecting ? 'hidden @min-[296px]/composer:inline-flex' : undefined)}
          busy={busy}
          connecting={isStarting && !folderBusy?.work}
          // The strip says what runs and for how long; a second clock would run beside it.
          footerStatus={folderBusy?.work || macHand.work || (isUnderHead && busy) ? null : footerStatus}
          displayStatus={displayStatus}
          turnElapsedLabel={turnElapsedLabel}
          folderHeld={folderBusy !== null}
          isStopAbove={macHand.work !== null}
          onStop={() => {
            stopTurn();
            requestComposerFocus();
          }}
          onStopConnecting={() => {
            // A run waits on this connection for its next request: the Stop ends the run, not only the connection.
            if (mapping.driving) mapping.stop();
            restartedOpeningNonceRef.current = openingNonce;
            markConnectStopped(true);
            if (openingNonce !== null) onStoppedRequest?.(openingNonce);
            void stop();
            requestComposerFocus();
          }}
          sendDisabled={(!canSend && !connecting && !startsAgainOnSend && !(busy && queues && pending === null)) || (busy && !queues) || doReturnedWordsWait || goingRequest !== null || saysNothing(draft)}
          onSend={() => { if (!commandList.enter()) submit(); }}
          sendKeys={sendKey === 'enter' ? t('composerHint') : t('composerHintCommand', { key: commandKey() })}
        />

        {isUnderHead ? null : history}
        <MappingRunRequestsDialog items={requestList} canOpen={canOpenRequest} onOpen={openRequest} onClose={() => setRequestList(null)} />
        <LeaveConversationQuestion subject={question} commands={commands} onStay={stay} onLeave={leave} />
      </div>

      {historyOpen && (sessions.length > 0 || sessionsUnreadable) ? (
        <button
          type="button"
          aria-label={t('closeHistory')}
          data-testid="talk-history-scrim"
          onClick={() => setHistoryOpen(false)}
          className="absolute inset-0 cursor-default bg-[color:var(--color-overlay-1)]"
        />
      ) : null}
      <PresentationSurface
        t={t}
        visible={presentationVisible}
        trace={presentation.heldPresentationTrace}
        activeIndex={presentation.activePresentationIndex}
        onChangeScene={presentation.focusPresentationScene}
        onFocusCitation={onMapIntent
          ? (slug, toolCallId) => onMapIntent({ kind: 'focus', slug, toolCallId })
          : undefined}
        onOpenMap={onPresentationOpenMap
          ? (scene) => onPresentationOpenMap(scene.focus.slug, scene.focus.toolCallId)
          : undefined}
        onAsk={presentation.askAboutPresentationScene}
        onClose={presentation.closePresentation}
      />
    </section>
  );
}

/** The agent's report in the words the run's card reads, one object while nothing in it changes. */
function useMappingWork(
  activity: Pick<TurnActivity, 'kind' | 'label' | 'target'> | null,
  asking: boolean,
  request: TalkTurnRequest | null,
  vaultRoot: string | null,
): TurnWorkReport | null {
  const kind = activity?.kind ?? null;
  const labelKind = activity?.label?.kind ?? null;
  const labelText = activity?.label?.text ?? null;
  const rawTarget = activity?.target ?? null;
  const target = rawTarget && vaultRoot && rawTarget.startsWith(`${vaultRoot}/`) ? rawTarget.slice(vaultRoot.length + 1) : rawTarget;
  const requestAction = asking ? request?.action ?? null : null;
  const requestTarget = asking ? request?.target ?? null : null;
  const waitKey = asking ? request?.waitKey ?? null : null;
  return useMemo(() => (kind === null ? null : {
    kind,
    label: labelKind === null ? null : { kind: labelKind, text: labelText ?? '' },
    target,
    asking,
    request: requestAction === null ? null : { action: requestAction, target: requestTarget, waitKey },
  }), [asking, kind, labelKind, labelText, requestAction, requestTarget, target, waitKey]);
}

/** The row and the folder's figures; only the map conversation renders it, inside the folder's provider. */
function MapConversationMapping({ folder, mapping, figuresRef, writesWithoutCard, canStart, seated, cardWaits, onShownChange }: {
  folder: string;
  mapping: MappingRunDriver;
  figuresRef: RefObject<MappingFiguresReader>;
  writesWithoutCard: boolean | null;
  canStart: boolean;
  seated: boolean;
  /** A permission card waits: the offer, which nobody can press meanwhile, leaves it the height. */
  cardWaits: boolean;
  onShownChange: (shown: boolean) => void;
}) {
  const figures = useFolderMappingFigures();
  useLayoutEffect(() => {
    figuresRef.current = figures.reader;
  });
  const [collapsed, setCollapsed] = useState(() => collapsedMappingFolders.has(folder));
  const { run } = mapping;
  const shown = run !== null || (figures.resting?.figures.abilitiesUncovered ?? 0) > 0;
  useMappingStage(folder, shown && seated);
  useEffect(() => {
    onShownChange(shown);
    return () => onShownChange(false);
  }, [onShownChange, shown]);
  if (!shown || (cardWaits && run === null)) return null;
  return (
    <MappingRunRow
      run={run}
      resting={figures.resting?.figures ?? null}
      writesWithoutCard={writesWithoutCard}
      canStart={canStart}
      collapsed={collapsed}
      onStart={mapping.start}
      onStop={mapping.stop}
      onClose={() => workRuns.closeRun(`mapping:${folder}`)}
      onCollapse={() => {
        collapsedMappingFolders.add(folder);
        setCollapsed(true);
      }}
      onExpand={() => {
        collapsedMappingFolders.delete(folder);
        setCollapsed(false);
      }}
    />
  );
}
