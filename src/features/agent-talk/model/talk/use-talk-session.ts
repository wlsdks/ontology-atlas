import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocale } from 'use-intl';

import { wordsAbout } from '@/shared/lib/agent-chat/talk/talk-program';
import type { GivenAnswer, HandOfTalk, OpenAsk, TalkChange, TalkLine, TalkPanel, TalkView, TurnLimit, WrittenBy } from '@/shared/contract/task-asks';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import type { AgentWorkReceipt } from '@/shared/lib/meaning-transition/agent-work-receipt';
import { preferredConversationModel, readAgentDefaults } from '@/shared/lib/preferences/agent-default-preferences';
import { readAskBeforeEveryWrite, useAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';
import { deadline, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

import { nextEventId, type TalkEvent, type TalkSessionStatus } from '../conversation/talk-events';
import { useDrawnEvents } from '../conversation/use-drawn-events';
import { useIdleStop } from '../idle-stop';
import type { InvestigationSendGuard } from '../investigation/guard';
import { readReportedPlan, type ReportedPlan } from '../investigation/reported-plan';
import { askedTarget } from '../permissions/asked-target';
import type { PendingPermission } from '../permissions/ask-permission';
import type { TalkPermissionRequest } from '../permissions/permission-request';
import { refuseOpenAsk } from '../permissions/refuse-open-ask';
import { sessionSystemPrompt } from '../runtime-wiring/vault-handoff-prompt';
import { hasVaultMcpServer } from '../runtime-wiring/vault-mcp-server';
import type { TalkSessionChoices } from '../session-choices/talk-session-choices';
import { modeKeepsGate } from '../session-choices/mode-safety';
import { pickAhead, talkPickedAhead, usePickedAhead } from '../session-choices/picked-ahead';
import { readTalkTrouble } from '../trouble/talk-trouble';
import { chosenInTalk, keepChosenInTalk, rememberedEffort, rememberedModel, rememberEffort, rememberModel } from '../session-choices/remembered-choices';
import { withoutErrorEcho } from '../trouble/error-echo';
import { isSameTrouble } from '../trouble/talk-trouble';
import { turnEventsSnapshot, type TalkTurnCompletion, type TalkTurnStart, type ActiveTurn, type PastTurn } from '../turns/talk-turn';
import { cutOffAllowedCalls, forgetEndedCalls, noteAllowedCall, type AllowedCalls } from '../turns/allowed-calls';
import { earlyEnds, withEndedEarlyMarks } from '../turns/ended-early';
import { beginOwnTurn, endOwnTurn, NotSent, sendTurn, type TurnClient, type TurnSendSession } from '../turns/send-turn';
import { settleCall, TERMINAL_TOOL_STATES } from '../turns/settled-call';
import { turnTakesUndo } from '../turns/turn-undo';
import type { KeptTalk, StaysFor, UseTalkSessionOptions, UseSession } from '../held-session';
import { endedReceipt, workReceipt } from '../work-receipts/work-receipt';
import { requestOf } from './ask-of-talk';
import { askThePerson, type Pressed } from './ask-the-person';
import { NO_MODEL_NAMED, type ModelsOffer } from './models-of-talk';
import { claudeVersions } from '@/shared/lib/claude-versions';
import { modelsTold } from './models-told';
import { offerShownOf } from './offer-shown';
import { forPanelOf, latestOf, type LetsGo, listedIn, NOTICE_OF_KEPT, openTalks, summariesOf, unseenOf, type WhyKept } from './past-talks';
import { canOpenWith, instructionsFor, NEEDS_CLAUDE_CODE, talkProgramOf } from './program-of-talk';
import { beganAgain, failureOfStep, FIX_COMMANDS_ASK, isPlanStep, modelStandsIn, noticesOfStep, NOT_KEPT, NOTHING_TOLD, planEntriesOf, readsDetail, rowOf, UNHEARD_PAST, withNotices, withRow } from './rows-of-talk';
import type { SessionTalk } from './session-talk';
import { needsTerminalOf, notBegunFailure, openFailure } from './standing-of-talk';
import { createTalkLink, type TalkLink } from './talk-link';
import { CANNOT_GO_ON, type TalkOpened, type TalkOpening, type TalksHere, type TalkWire } from './talk-contract';
import { followUndo, type UndoFollowed } from './undo-of-talk';
import { commandEntered, heardInTalk, heldBecame, heldFor, inNoTerminal, isOfHeldTurn, NO_TURNS, openingNotEntered, released, rowOfSaid, type Said, type Sent, type TurnBook, unsentAtTheEnd, waitingIn, withoutSent, withSent } from './whose-turn';

/** After this long without a word, Claude Code most likely asks its first question, which only its terminal shows. */
export const LONG_UNHEARD_MS = 6_000;
export const TURN_STOP_GRACE_MS = 5_000;
/** An opening whose answer is lost may run by now. The same one again opens nothing and tells its terminal. */
const OPENING_ASKS = 3;
const NO_COMMANDS: readonly string[] = [];
/** The processes under the terminal say what runs, so an answer that fails only comes later. */
const isToldOfCommands = () => true;
const NOTHING = () => {};
const NO_TALKS: TalksHere = { talks: [], isWhole: true };

const OPEN_MODES = ['the-persons', 'plan'] as const satisfies readonly TalkOpening['mode'][];
const isOpenMode = (mode: string): mode is TalkOpening['mode'] => (OPEN_MODES as readonly string[]).includes(mode);
const listed = (id: string): TalkSessionChoices['modes'][number] => ({ id, name: id, description: null });
const MODES: TalkSessionChoices['modes'] = OPEN_MODES.map(listed);
/** A mode that only a report names is in the list while the conversation is in it. */
const withCurrent = (choices: TalkSessionChoices): TalkSessionChoices => {
  const { currentModeId: id, modes } = choices;
  return id === null || modes.some((mode) => mode.id === id) ? choices : { ...choices, modes: [...modes, listed(id)] };
};
/** Later ones are stricter, as in Rust. */
const STRICTNESS: readonly TurnLimit[] = ['follows', 'asks-each-write', 'reads-only'];
const stricter = (one: TurnLimit, other: TurnLimit): TurnLimit => (STRICTNESS.indexOf(one) < STRICTNESS.indexOf(other) ? other : one);
const panelOf = (job: string | null): TalkPanel => (job === null ? { kind: 'of-the-folder' } : { kind: 'of-a-job', job });
const REFUSED = { kind: 'refuse', reason: '' } as const satisfies GivenAnswer;

const knownModel = ({ models, answers }: ModelsOffer, id: string | null): string | null => (answers?.id === id || models.some((model) => model.id === id) ? id : null);
const effortsOf = ({ models, answers, efforts }: ModelsOffer, id: string | null): readonly string[] =>
  (id === null ? efforts : [...models, ...(answers ? [answers] : [])].find((model) => model.id === id)?.efforts ?? []);

interface ModelOfTalk {
  chosen: string | null;
  /** It ran with a chosen one, which it keeps as it goes on: the person's own setting no longer reaches it. */
  isFixed: boolean;
  effort: string | null;
}
const NO_MODEL: ModelOfTalk = { chosen: null, isFixed: false, effort: null };

/** One that `chosen` cannot think for is let go of; what a model takes is not known before its program was asked. */
const withItsEffort = (offered: ModelsOffer, model: ModelOfTalk): ModelOfTalk => {
  const efforts = effortsOf(offered, model.chosen);
  return model.effort === null || efforts.length === 0 || efforts.includes(model.effort) ? model : { ...model, effort: null };
};

const choicesOf = (offered: ModelsOffer, currentModeId: string, { chosen, isFixed, effort }: ModelOfTalk): TalkSessionChoices => ({
  models: [...(chosen === null || !isFixed ? [{ id: NO_MODEL_NAMED, name: '', description: null }] : []), ...offered.models],
  currentModelId: chosen ?? NO_MODEL_NAMED, answers: offered.answers, efforts: effortsOf(offered, chosen), currentEffort: effort, modes: MODES, currentModeId, unverifiedModeIds: [], droppedModeCount: 0,
});

/**
 * A conversation with the person's own Claude Code or Codex, which runs in a terminal of Atlas: its rows come from
 * the talk Atlas hears of it, and each question is answered through that talk, by the person alone. What a
 * request or a setting of Atlas allows no further goes with the message as its limit, which Atlas holds. The first
 * message opens the terminal, so a panel that is only looked at starts nothing.
 */
export function useTalkSession({
  runtimeId, vaultRoot, mcpServers, readMoreServers, approvalSettleMs = 0, onWorkReceipt, onTurnStarted, captureTaskBaseline, undoableTurns = false,
  asksEachWrite = false, turnAsksEachWrite, isOutsidePlace, turnReadOnly, turnOutlivesScreen, onToolSettled, systemPromptAppendix = null, rememberChoices = false, resumeLatest = false, resumeFirst = null, job = null,
  putAway = false, sendsLeftWords = false, leftAtRest = false, isFolderWanted = false, onWorkEnded, onWaitingUnsent, fixId = null, mayHaveHand = false, isHandWithheld, folderHeld = false,
}: UseTalkSessionOptions, wire: TalkWire): ReturnType<UseSession> & { talk: SessionTalk } {
  const locale = useLocale();
  const program = talkProgramOf(runtimeId) ?? 'claude-code';
  const askBeforeEveryWrite = useAskBeforeEveryWrite();
  const latest = useLatestRef({ asksEachWrite, turnAsksEachWrite, isOutsidePlace, turnReadOnly, turnOutlivesScreen, onToolSettled, onWorkReceipt, onWorkEnded, onWaitingUnsent, readMoreServers, resumeLatest, resumeFirst, job, folderHeld, systemPromptAppendix, mcpServers, mayHaveHand, isHandWithheld, putAway, locale });
  const currentTurnScopeRef = useRef({ runtimeId, vaultRoot });
  useLayoutEffect(() => {
    currentTurnScopeRef.current = { runtimeId, vaultRoot };
  }, [runtimeId, vaultRoot]);

  const { events, eventsRef, lastTurnUpdateAt, drawText, noteTurnUpdate, updateEvents, joinText } = useDrawnEvents(putAway);
  const [status, setStatus] = useState<TalkSessionStatus>('idle');
  const statusRef = useRef<TalkSessionStatus>('idle');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const [commands, setCommands] = useState(NO_COMMANDS);
  const [error, setError] = useState<string | null>(null);
  const [retriedError, setRetriedError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingPermission | null>(null);
  const [approvedOntologyWrite, setApprovedOntologyWrite] = useState<TalkPermissionRequest | null>(null);
  const [activeTurnReadOnly, setActiveTurnReadOnly] = useState(false);
  const [activeTurnOutlivesScreen, setActiveTurnOutlivesScreen] = useState(false);
  const [turnStopping, setTurnStopping] = useState(false);
  const [reportedPlan, setReportedPlan] = useState<ReportedPlan | null>(null);
  /** Of a program that was not asked nothing is known until it says so. */
  const offered = useCallback((): ModelsOffer => modelsTold.read(program, vaultRoot), [program, vaultRoot]);
  const [choices, setChoicesState] = useState(() => choicesOf(offered(), 'the-persons', NO_MODEL));
  const choicesRef = useRef(choices);
  const [terminal, setTerminal] = useState<string | null>(null);
  const [isRejoining, setIsRejoining] = useState(false);
  const [handGiven, setHandGiven] = useState<{ session: string | null; hand: HandOfTalk } | null>(null);
  const [beginsBlank, setBeginsBlank] = useState(false);
  const [talkView, setTalkView] = useState<TalkView | null>(null);
  const [turnMessage, setTurnMessage] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<SessionTalk['waiting']>([]);
  const [longUnheard, setLongUnheard] = useState<'start' | 'message' | null>(null);
  const [refusedTerminal, setRefusedTerminal] = useState<string | null>(null);
  const [isTypedOnly, setIsTypedOnly] = useState(false);
  /** Of every agent, for the person to pick from. */
  const [past, setPast] = useState<TalksHere>(NO_TALKS);

  const listenersRef = useRef(new Set<() => void>());
  const linkRef = useRef<TalkLink | null>(null);
  const activeTurnRef = useRef<ActiveTurn | null>(null);
  const lastTurnRef = useRef<PastTurn | null>(null);
  const generationRef = useRef(0);
  const disposedRef = useRef(false);
  const changingModeRef = useRef(0);
  /** The end of the terminal that a choice waits for: a message prompted before it is over would be wiped with it. */
  const choosingRef = useRef<Promise<void> | null>(null);
  /** The person chose before a conversation stood, which a chat of before then goes on with. */
  const hasChosenRef = useRef(false);
  /** The rows of before stand, and no start has looked at the agents of the folder yet. */
  const isOnlyShownRef = useRef(false);
  const openAsksRef = useRef(0);
  const askChainRef = useRef<Promise<unknown>>(Promise.resolve());
  const sessionConsentRef = useRef(false);
  const gateOffRef = useRef(false);
  const latestUserRequestRef = useRef<string | null>(null);
  const pendingResolverRef = useRef<((optionId: string | null) => void) | null>(null);
  const permissionDecisionTimerRef = useRef<CancelDelay | null>(null);
  const turnStopTimerRef = useRef<CancelDelay | null>(null);
  const approvedOntologyWriteRef = useRef<TalkPermissionRequest | null>(null);
  const approvedReceiptsRef = useRef(new Map<string, { toolCallId: string | null; receipt: AgentWorkReceipt }>());
  const allowedCallsRef = useRef<AllowedCalls>(new Map());
  const turnReadOnlyRef = useRef<UseTalkSessionOptions['turnReadOnly']>(undefined);
  const turnOutlivesScreenRef = useRef<UseTalkSessionOptions['turnOutlivesScreen']>(undefined);
  const onToolSettledRef = useRef<UseTalkSessionOptions['onToolSettled']>(undefined);
  /** The conversation that goes on here, by the id of its first opening; `null` before its first message. */
  const goesOnRef = useRef<string | null>(null);
  /** The last terminal it was shown under. Atlas knows by it which one goes on where it was cleared there. */
  const shownInRef = useRef<string | null>(null);
  const isWantedHereTooRef = useRef(false);
  const [clearedInto, setClearedInto] = useState<string | null>(null);
  const clearedIntoRef = useRef<string | null>(null);
  /** The conversation the next start shows; `undefined` leaves it to the panel's own wish. */
  const nextRef = useRef<string | null | undefined>(undefined);
  const modeRef = useRef<TalkOpening['mode']>('the-persons');
  const toldModeRef = useRef<string | null>(null);
  const modelRef = useRef<ModelOfTalk>(NO_MODEL);
  const toldModelRef = useRef<string | null>(null);
  /** What the terminal was last told that the whole conversation lets it do. */
  const heldLimitRef = useRef<TurnLimit | null>(null);
  /** The same for whether it goes on asking after this sitting. */
  const keptAskingRef = useRef(false);
  /** Lines of before are drawn: what followed from them was done then. */
  const isTakingUpRef = useRef(false);
  const takingUpRef = useRef<string | null>(null);
  const startingRef = useRef<{ runtimeId: string; generation: number; starts: Promise<void> } | null>(null);
  const holdingRef = useRef<Promise<void> | null>(null);
  /** That of the last message: a turn Claude Code begins by itself keeps the limit of the one before. */
  const turnLimitRef = useRef<TurnLimit>('follows');
  /** An investigation asks before each write, and so does what is said after it. */
  const investigatesRef = useRef(false);
  const undoRef = useRef<UndoFollowed | null>(null);
  /** An opening by the conversation's own id did not become one, so another has to be its first. */
  const isIdSpentRef = useRef(false);
  const bookRef = useRef<TurnBook>(NO_TURNS);
  const questionsRef = useRef(new Map<string, AbortController>());
  const answeringRef = useRef(new Set<Promise<void>>());
  const detailsRef = useRef(new Map<string, Promise<void>>());
  /** What a turn nobody here sent began from is read while Claude Code already works. */
  const startingPointRef = useRef<Promise<void> | null>(null);
  /** The last message that was not sent is with whoever wrote it again, and may stand in no terminal. */
  const areWordsBackRef = useRef(false);
  const openingRef = useRef<Promise<unknown> | null>(null);
  /** Leaves the terminal that is opening to itself, which ends it as soon as it is there. */
  const abandonOpeningRef = useRef<(() => void) | null>(null);
  /** Takes the first message back while no word of its program came; `false` once one did. */
  const takeBackUnheardRef = useRef<(() => boolean) | null>(null);
  /** The program is being started with no message, and a message sent meanwhile goes to that one. What came of it, or the error where none did. */
  const unaskedRef = useRef<Promise<'opened' | 'stopped' | { failure: string }> | null>(null);
  /** Takes a message back that waits for the program to stand at its line. */
  const takeBackWaitingRef = useRef<(() => void) | null>(null);
  const stoppingRef = useRef<Promise<void> | null>(null);
  const showingRef = useRef<Promise<void> | null>(null);
  const reopenRef = useRef<(() => Promise<void>) | null>(null);
  const askRef = useRef<(view: TalkView, ask: OpenAsk, lostAnswers: number) => void>(NOTHING);
  const promptRef = useRef<TurnClient['prompt'] | null>(null);
  const clientRef = useRef<TurnClient>({ prompt: (...sent) => promptRef.current!(...sent) });
  const takeRef = useRef<(view: TalkView, change: TalkChange | null) => void>(NOTHING);
  const link = useCallback((): TalkLink => (linkRef.current ??= createTalkLink(wire, { onHeard: (view, change) => takeRef.current(view, change) })), [wire]);

  const setStatusTracked = useCallback((next: TalkSessionStatus) => {
    drawText();
    statusRef.current = next;
    setStatus(next);
    setSessionId(sessionIdRef.current);
  }, [drawText]);
  const push = useCallback((event: TalkEvent) => updateEvents((previous) => [...previous, event]), [updateEvents]);
  const setChoices = useCallback((next: TalkSessionChoices) => {
    choicesRef.current = next;
    setChoicesState(next);
  }, []);
  const setApprovedOntologyWriteTracked = useCallback((request: TalkPermissionRequest | null) => {
    approvedOntologyWriteRef.current = request;
    setApprovedOntologyWrite(request);
  }, []);
  const emitWorkReceipt = useCallback((receipt: AgentWorkReceipt) => {
    try {
      latest.current.onWorkReceipt?.(receipt);
    } catch {
      // A local audit write must never strand the answer to a permission request.
    }
  }, [latest]);
  const closeOpenReceipts = useCallback(() => {
    for (const { receipt } of approvedReceiptsRef.current.values()) emitWorkReceipt(endedReceipt(receipt, 'cancelled'));
    approvedReceiptsRef.current.clear();
  }, [emitWorkReceipt]);
  const markEndedEarly = useCallback((session: string) => updateEvents((previous) => withEndedEarlyMarks(session, previous)), [updateEvents]);
  const failTurn = useCallback((said: string) => {
    const message = wordsAbout(program, said);
    updateEvents((previous) => [...withoutErrorEcho(previous, message)]);
    setError(message);
    return message;
  }, [program, updateEvents]);

  /** With the conversation, as the folder keeps only what was picked last in any of them. */
  const keepChosen = useCallback(() => {
    const id = clearedIntoRef.current ?? goesOnRef.current;
    const { chosen: model, effort, isFixed: hasRun } = modelRef.current;
    if (rememberChoices && id !== null) keepChosenInTalk(id, { model, effort, hasRun });
  }, [rememberChoices]);

  /** Gives the conversation to another panel, as the person picked it there. */
  const giveAwayRef = useRef<LetsGo>(() => Promise.resolve('at-work'));
  const letGoRef = useRef<LetsGo>((isWanted) => giveAwayRef.current(isWanted));
  /** The last pick of a conversation counts. While another panel is asked for it, this one takes no words. */
  const pickRef = useRef(0);
  const isAskingForPickRef = useRef(false);
  /** Where this one stood before it asked. */
  const restsAtRef = useRef<TalkSessionStatus | null>(null);

  /** `all` has those of other jobs too, which this panel offers to nobody. */
  const readPast = useCallback(async (): Promise<{ here: TalksHere; all: TalksHere }> => {
    if (vaultRoot === null) return { here: NO_TALKS, all: NO_TALKS };
    const shown = sessionIdRef.current;
    const all = await wire.list({ folder: vaultRoot, fix: fixId });
    const read = forPanelOf(program, latest.current.job, all);
    setPast(listedIn(program, latest.current.job, all));
    if (shown === null || sessionIdRef.current !== shown) return { here: read, all };
    const there = shownInRef.current === null ? undefined : read.talks.find(({ terminal: at }) => at === shownInRef.current);
    const now = there ?? read.talks.find(({ id }) => id === (clearedIntoRef.current ?? shown));
    const other = there === undefined ? clearedIntoRef.current : there.id === shown ? null : there.id;
    if (other !== clearedIntoRef.current) {
      if (clearedIntoRef.current !== null) openTalks.leave(clearedIntoRef.current);
      if (other !== null) openTalks.hold(other, letGoRef.current);
      setClearedInto(clearedIntoRef.current = other);
      if (other !== null) keepChosen();
    }
    if (now?.isKept === false) updateEvents((rows) => withNotices(rows, null, [NOT_KEPT]));
    return { here: read, all };
  }, [fixId, keepChosen, latest, program, updateEvents, vaultRoot, wire]);

  const finishTurn = useCallback((outcome: TalkTurnCompletion['outcome'], stopReason: string | null, failure: string | null = null) => {
    const active = activeTurnRef.current;
    if (!active) return;
    activeTurnRef.current = null;
    bookRef.current = released(bookRef.current);
    lastTurnRef.current = { start: active.start, investigation: active.investigation, readOnly: active.readOnly };
    const isCutShort = active.cancelRequested || stopReason === 'session_closed';
    // One stopped in the terminal: nothing here told the person so.
    const isStoppedThere = !isCutShort && stopReason === 'cancelled';
    const endedEarly = stopReason === 'not_sent' || stopReason === 'not_started' || stopReason === 'not_told' ? null : isCutShort || isStoppedThere ? 'stopped' : outcome === 'failed' ? (failure !== null && readTalkTrouble(failure).kind === 'model' ? 'no-model' : 'failed') : null;
    if (endedEarly) earlyEnds.note(active.start.sessionId, eventsRef.current, active.start.userEventId, endedEarly);
    if (isStoppedThere) markEndedEarly(active.start.sessionId);
    if (outcome === 'completed') setRetriedError(null);
    if (!isCutShort) forgetEndedCalls(allowedCallsRef.current);
    undoRef.current?.ended();
    undoRef.current = null;
    // A card of the turn that just ended must not stay answerable: its write would be allowed after the turn is over.
    refuseOpenAsk({ permissionDecisionTimerRef, pendingResolverRef, setPending });
    setActiveTurnReadOnly(false);
    setActiveTurnOutlivesScreen(false);
    setTurnStopping(false);
    turnStopTimerRef.current?.();
    turnStopTimerRef.current = null;
    void readPast();
    if (!active.observer) return;
    const completion: TalkTurnCompletion = {
      ...active.start,
      endedAt: new Date().toISOString(),
      outcome: active.cancelRequested ? 'cancelled' : outcome,
      stopReason,
      events: turnEventsSnapshot(eventsRef.current, active.start.userEventId),
    };
    updateEvents((previous) => (previous.some((event) => event.kind === 'tool' && event.outputEvidence)
      ? previous.map((event) => {
        if (event.kind !== 'tool' || !event.outputEvidence) return event;
        const { outputEvidence: _handedOver, ...kept } = event;
        return kept;
      })
      : previous));
    // What the caller does with a turn that ended is its own: it neither repeats the turn nor fails it.
    try {
      void Promise.resolve(active.observer(completion)).catch((failure: unknown) => reportWebviewError('unhandledrejection', failure));
    } catch (failure) {
      reportWebviewError('unhandledrejection', failure);
    }
  }, [eventsRef, markEndedEarly, readPast, updateEvents]);

  /** Ends the terminal once every open question was refused, and leaves the rows; the next message goes on. */
  const endTerminal = useCallback(async () => {
    refuseOpenAsk({ permissionDecisionTimerRef, pendingResolverRef, setPending });
    // Refused before its terminal ends, so that nothing takes the end of it for an answer.
    await Promise.allSettled(answeringRef.current);
    const unsent = unsentAtTheEnd(bookRef.current, link().view());
    const ending = link().end().catch((failure: unknown) => reportWebviewError('unhandledrejection', failure));
    setTerminal(null);
    setTalkView(null);
    toldModeRef.current = null;
    toldModelRef.current = null;
    heldLimitRef.current = null;
    bookRef.current = inNoTerminal(bookRef.current);
    setWaiting([]);
    if (unsent.length > 0) latest.current.onWaitingUnsent?.(unsent);
    setCommands(NO_COMMANDS);
    questionsRef.current.clear();
    detailsRef.current.clear();
    await ending;
  }, [latest, link]);

  const restingMode = useCallback(() => setChoices(choicesOf(offered(), modeRef.current, modelRef.current)), [offered, setChoices]);

  const limitOfTalk = useCallback((): TurnLimit =>
    (readAskBeforeEveryWrite() || latest.current.asksEachWrite || investigatesRef.current ? 'asks-each-write' : 'follows'), [latest]);
  const leftRunning = useCallback(async (): Promise<boolean | null> => {
    const at = link().terminal();
    if (at === null) return false;
    const left = await wire.leftRunning(at);
    // One that ended meanwhile took its commands with it.
    if (link().terminal() !== at) return false;
    if (left.kind === 'not-known') return null;
    setCommands(left.kind === 'commands' ? left.names : NO_COMMANDS);
    return left.kind === 'commands';
  }, [link, wire]);
  /** Ends the agent so that the next message starts it anew, and says what that ends with it. */
  const endForNewStart = useCallback(async () => {
    const generation = generationRef.current;
    const endedWork = await leftRunning();
    await endTerminal();
    // A stop that came meanwhile says it itself.
    if (endedWork !== false && generationRef.current === generation) latest.current.onWorkEnded?.(endedWork === true);
  }, [endTerminal, latest, leftRunning]);

  /** Without a word that a stricter limit holds, only an agent that begins with it can be trusted to keep it. */
  const beginAgainUnder = useCallback(async () => {
    if (readAskBeforeEveryWrite()) push({ kind: 'notice', id: nextEventId(), text: 'allow-taken-back' });
    if (activeTurnRef.current?.isPrompted) return reopenRef.current?.();
    await endForNewStart();
    restingMode();
  }, [endForNewStart, push, restingMode]);
  const holdLimit = useCallback((): true | Promise<boolean> => {
    const isAsWished = () => heldLimitRef.current === limitOfTalk() && keptAskingRef.current === investigatesRef.current;
    if (link().terminal() === null || isAsWished()) return true;
    const hold = async () => {
      for (let at = link().terminal(); at !== null && !isAsWished(); at = link().terminal()) {
        const [limit, keepsAsking] = [limitOfTalk(), investigatesRef.current];
        const isHeld = await wire.hold(at, limit, keepsAsking);
        if (isHeld !== 'not-held' && isHeld.kind === 'from-its-next-start' && isHeld.ended.kind !== 'nothing') latest.current.onWorkEnded?.(isHeld.ended.kind === 'commands');
        if (link().terminal() !== at) continue;
        if (isHeld !== 'not-held' && isHeld.kind === 'now') [heldLimitRef.current, keptAskingRef.current] = [limit, keepsAsking];
        // The stricter one stands meanwhile, and the next message asks again.
        else if (isHeld === 'not-held' && limit === 'follows') return;
        else await beginAgainUnder();
      }
    };
    holdingRef.current ??= hold().finally(() => { holdingRef.current = null; });
    return holdingRef.current.then(() => true);
  }, [beginAgainUnder, latest, limitOfTalk, link, wire]);
  const limitOfMessage = useCallback((start: TalkTurnStart, isReadOnly: boolean): TurnLimit =>
    (isReadOnly ? 'reads-only' : latest.current.turnAsksEachWrite?.(start) === true ? 'asks-each-write' : 'follows'), [latest]);

  const refusals = useMemo(() => ({ permissionDecisionTimerRef, pendingResolverRef, setPending }), []);
  const cancelTurn = useCallback(() => {
    if (activeTurnRef.current) activeTurnRef.current.cancelRequested = true;
    refuseOpenAsk(refusals);
    cutOffAllowedCalls(allowedCallsRef.current, push);
  }, [push, refusals]);
  /** Stop holds whether Claude Code heeds it or not: a turn still open after the grace ends with its terminal. */
  const stopTurn = useCallback(() => {
    const active = activeTurnRef.current;
    if (!active || active.stopping) return;
    if (takeBackWaitingRef.current) return takeBackWaitingRef.current();
    if (abandonOpeningRef.current) return abandonOpeningRef.current();
    // It may stand at its first question, which an Escape or an Enter would answer for the person.
    if (takeBackUnheardRef.current?.()) return;
    active.stopping = true;
    setTurnStopping(true);
    cancelTurn();
    const at = link().terminal();
    // Escape is for its questions too, so it is sent once they are answered.
    if (at !== null) void Promise.allSettled(answeringRef.current).then(() => (link().terminal() === at ? wire.stop(at) : null));
    turnStopTimerRef.current = deadline(() => {
      turnStopTimerRef.current = null;
      if (activeTurnRef.current === active) void reopenRef.current?.();
    }, TURN_STOP_GRACE_MS);
  }, [cancelTurn, link, wire]);

  const noteMode = useCallback(({ runsWith: { mode, model } }: TalkView) => {
    if (model !== null && model !== toldModelRef.current) {
      claudeVersions.note(model);
      // The first one told is what it began with; another was picked in its terminal.
      if (toldModelRef.current !== null && modelRef.current.chosen !== null) {
        modelRef.current = NO_MODEL;
        keepChosen();
        setChoices(choicesOf(offered(), choicesRef.current.currentModeId ?? modeRef.current, NO_MODEL));
      }
      toldModelRef.current = model;
    }
    if (mode === null || mode === toldModeRef.current) return;
    const from = toldModeRef.current ?? modeRef.current;
    toldModeRef.current = mode;
    modeRef.current = mode === 'plan' ? 'plan' : 'the-persons';
    setChoices({ ...choicesRef.current, currentModeId: mode });
    // The first one told is what the person's own settings name: nobody moved it. Under a limit no mode writes unasked.
    if (modeKeepsGate(mode) || from === mode || from === 'the-persons' || limitOfTalk() !== 'follows') return;
    push({ kind: 'notice', id: nextEventId(), text: 'mode-moved', mode, from, serverGate: false });
  }, [keepChosen, limitOfTalk, offered, push, setChoices]);

  const turnSession = useMemo<TurnSendSession>(() => ({
    runtimeId, vaultRoot, onTurnStarted, captureTaskBaseline, undoableTurns: false,
    clientRef, sessionIdRef, activeTurnRef, lastTurnRef, statusRef, generationRef, disposedRef, changingModeRef, openAsksRef, choicesRef,
    sessionConsentRef, gateOffRef, turnReadOnlyRef, turnOutlivesScreenRef, currentTurnScopeRef, latestUserRequestRef,
    setActiveTurnReadOnly, setActiveTurnOutlivesScreen, setReportedPlan, setLastTurnUpdateAt: noteTurnUpdate, failTurn, keepDiagnostic: NOTHING, push,
    takeBackRequest: (id) => updateEvents((previous) => previous.filter((event) => event.id !== id)),
    markEndedEarly, finishTurn, untilAtRest: () => Promise.resolve(), holdAskingMode: holdLimit, untilModeChosen: () => choosingRef.current,
    isAskingNow: () => true, modeFailure: () => '', investigationHolds: () => limitOfTalk() !== 'follows', onPrompted: NOTHING,
    setStatusTracked, setApprovedOntologyWriteTracked,
  }), [captureTaskBaseline, failTurn, finishTurn, holdLimit, limitOfTalk, markEndedEarly, noteTurnUpdate, onTurnStarted, push, runtimeId, setApprovedOntologyWriteTracked, setStatusTracked, updateEvents, vaultRoot]);

  /** Reads what a step was given or gave back into its row, which waits for it before the turn ends. */
  const readDetail = useCallback((line: TalkLine, isOver: boolean, then: (row: TalkEvent | null) => void) => {
    const at = link().terminal();
    if (at === null || vaultRoot === null || line.body.kind !== 'step') return;
    const { step } = line.body;
    const generation = generationRef.current;
    const before = detailsRef.current.get(line.id) ?? Promise.resolve();
    const reading = before.then(async () => {
      const read = await wire.step(at, line.id);
      const detail = read === 'unread' ? null : read;
      if (generationRef.current !== generation) return;
      if (isPlanStep(step)) {
        const entries = planEntriesOf(detail);
        if (entries) setReportedPlan((previous) => readReportedPlan(previous, entries));
        return;
      }
      const row = rowOf(line, { folder: vaultRoot, detail, evidence: activeTurnRef.current?.observer !== null });
      const shown = eventsRef.current.find((event) => event.id === line.id);
      // Its end may have been drawn while its beginning was still read.
      const drawn = row?.kind === 'tool' && shown?.kind === 'tool' && shown.replayed ? { ...row, replayed: true as const } : row;
      if (drawn && (isOver || shown?.kind !== 'tool' || !TERMINAL_TOOL_STATES.has(shown.status))) updateEvents((previous) => withRow(previous, drawn));
      then(drawn);
    });
    detailsRef.current.set(line.id, reading);
    void reading.finally(() => {
      if (detailsRef.current.get(line.id) === reading) detailsRef.current.delete(line.id);
    });
  }, [eventsRef, link, updateEvents, vaultRoot, wire]);

  const settleRow = useCallback((row: TalkEvent) => {
    const session = sessionIdRef.current;
    if (row.kind !== 'tool' || session === null || !TERMINAL_TOOL_STATES.has(row.status)) return;
    const isCutOff = row.status === 'failed' && (activeTurnRef.current?.cancelRequested === true || allowedCallsRef.current.get(row.id)?.isCutOff === true);
    if (isCutOff) updateEvents((previous) => previous.map((event) => (event.id === row.id && event.kind === 'tool' ? { ...event, status: 'cancelled' } : event)));
    settleCall({ id: row.id, status: row.status, isCutOff, sessionId: session, isOfWriter: () => true }, {
      onToolSettledRef, approvedOntologyWriteRef, approvedReceiptsRef, allowedCallsRef, emitWorkReceipt, setApprovedOntologyWriteTracked,
    });
  }, [emitWorkReceipt, setApprovedOntologyWriteTracked, updateEvents]);

  const noteFailure = useCallback((line: TalkLine) => {
    const at = link().terminal();
    if (at === null) return;
    const generation = generationRef.current;
    void wire.step(at, line.id).then((read) => {
      const failure = read === 'unread' ? null : failureOfStep(line, read);
      if (failure === null || generationRef.current !== generation) return;
      // One that the person's Stop cut off is drawn as stopped, which is its reason.
      updateEvents((rows) => (rows.some((row) => row.kind === 'tool' && row.id === line.id && row.status === 'failed') ? withNotices([...rows], line.id, [failure]) : rows));
    });
  }, [link, updateEvents, wire]);

  const followTurnUndo = useCallback(() => {
    const start = activeTurnRef.current?.start;
    if (undoableTurns && start && turnTakesUndo(start) && undoRef.current === null) undoRef.current = followUndo(start.vaultRoot!, start.sessionId);
  }, [undoableTurns]);
  /** A turn that this conversation did not send runs: one typed in the terminal or queued, or one Claude Code began by itself. */
  const beginUnsentTurn = useCallback((said: Said | null) => {
    setError(null);
    if (statusRef.current === 'idle' || statusRef.current === 'exited') setStatusTracked('ready');
    // Of one that ran before this page looked, Atlas told the limit.
    if (said && takingUpRef.current === null) turnLimitRef.current = 'follows';
    startingPointRef.current = beginOwnTurn(turnSession, said && { userEventId: rowOfSaid(said), text: said.text });
    followTurnUndo();
  }, [followTurnUndo, setStatusTracked, turnSession]);
  const takeLine = useCallback((view: TalkView, line: TalkLine, before: string | null) => {
    if (vaultRoot === null) return;
    if (line.body.kind === 'person') {
      setIsTypedOnly(false);
      // One that no turn has taken up waits below the conversation, and has its row where a turn begins with it.
      if (line.turn === null && view.stands !== 'ended') return;
      if (bookRef.current.heard.get(line.id)?.sent?.row || eventsRef.current.some(({ id, kind }) => id === line.id && kind === 'user')) return;
    }
    const row = rowOf(line, { folder: vaultRoot });
    if (line.body.kind === 'step' && isPlanStep(line.body.step)) {
      if (line.body.state !== 'runs') readDetail(line, true, NOTHING);
      return;
    }
    if (!row) return;
    const previous = eventsRef.current;
    const shown = previous.find(({ id }) => id === row.id);
    if (row.kind === 'agent' && shown) return joinText(withRow(previous, row));
    noteTurnUpdate(Date.now());
    const needsDetail = line.body.kind === 'step' && readsDetail(line.body.step);
    const isOver = row.kind === 'tool' && TERMINAL_TOOL_STATES.has(row.status);
    const known = shown?.kind === 'tool' ? shown.rawInput : undefined;
    // What was read of the call stays; a line alone tells less of it.
    const told = row.kind === 'tool' && needsDetail && known !== undefined ? { ...row, rawInput: known, ...(isOver && shown?.kind === 'tool' ? { status: shown.status } : {}) } : row;
    const isRunning = view.turns.some(({ id, ended }) => id === line.turn && ended === null);
    const isHistory = shown?.kind === 'tool' ? shown.replayed === true : isTakingUpRef.current && !isRunning;
    const drawn = told.kind === 'tool' && isHistory ? { ...told, replayed: true as const } : told;
    updateEvents((rows) => withNotices(withRow(rows, drawn, before), row.id, noticesOfStep(line)));
    if (isTakingUpRef.current && line.turn !== view.turns.at(-1)?.id) {
      if (needsDetail) readDetail(line, isOver, NOTHING);
      return;
    }
    if (needsDetail) readDetail(line, isOver, (read) => { if (read) settleRow(read); });
    else settleRow(row);
    if (line.body.kind === 'step' && line.body.state === 'failed' && line.body.heldBack === null) noteFailure(line);
  }, [eventsRef, joinText, noteFailure, noteTurnUpdate, readDetail, settleRow, updateEvents, vaultRoot]);

  /** An allowed change of the map, and one the person refused, stand in the record of the work. */
  const noteDecision = useCallback((request: TalkPermissionRequest, origin: PendingPermission['origin'], isAllowed: boolean) => {
    if (request.reviewKind !== 'ontology-write') return;
    const receipt = workReceipt({
      request, sessionId: sessionIdRef.current, runtimeId, userRequest: latestUserRequestRef.current, origin,
      decision: isAllowed ? 'allowed' : 'rejected', result: isAllowed ? 'pending' : 'not-run', at: new Date().toISOString(), appliedWithoutReview: false,
    });
    emitWorkReceipt(receipt);
    if (isAllowed) approvedReceiptsRef.current.set(receipt.id, { toolCallId: request.toolCallId, receipt });
  }, [emitWorkReceipt, runtimeId]);

  /** Asks the person and sends what they pressed. Whatever else happens refuses. */
  const answerAsk = useCallback(async (view: TalkView, ask: OpenAsk, lostAnswers: number) => {
    const session = sessionIdRef.current;
    const at = link().terminal();
    if (vaultRoot === null || session === null || at === null) return;
    const question = new AbortController();
    questionsRef.current.set(ask.id, question);
    const request = requestOf(ask, { folder: vaultRoot, sessionId: session });
    const [generation, turn] = [generationRef.current, activeTurnRef.current];
    // Stop, another conversation or a turn that is over: nobody is left who could let it pass.
    const isCancelled = () => generationRef.current !== generation || activeTurnRef.current !== turn || turn?.cancelRequested === true;
    const originOf = (): PendingPermission['origin'] => {
      if (turn === null || !isOfHeldTurn(bookRef.current, view, ask)) return undefined;
      const { sessionId: of, vaultRoot: root, userEventId, text } = turn.start;
      return { sessionGeneration: generation, turn: { sessionId: of, vaultRoot: root, userEventId, text }, task: { outcome: text, nonGoals: null, structure: 'unstructured' }, taskBaseline: turn.taskBaseline };
    };
    let isShown = false;
    const press = async (): Promise<Pressed | null> => {
      await startingPointRef.current;
      if (question.signal.aborted || isCancelled()) return null;
      isShown = true;
      const origin = originOf();
      return askThePerson({
        card: { request, origin, ...(lostAnswers > 0 ? { lostAnswers } : {}), ...(latest.current.isOutsidePlace?.(request) === true ? { isOutsidePlace: true as const } : {}) },
        offer: offerShownOf(ask, stricter(limitOfTalk(), turnLimitRef.current), fixId !== null),
        slots: refusals, isOver: question.signal, settleMs: approvalSettleMs,
        onPressed: ({ kind }) => {
          const isAllowed = kind === 'allow-once' || kind === 'allow-as-offered';
          setApprovedOntologyWriteTracked(isAllowed && request.reviewKind === 'ontology-write' ? request : null);
          if (!isAllowed) noteDecision(request, origin, false);
        },
      });
    };
    openAsksRef.current += 1;
    const asked = askChainRef.current.then(press, press).finally(() => { openAsksRef.current -= 1; });
    askChainRef.current = asked;
    // eslint-disable-next-line no-restricted-syntax -- a card that failed is refused below
    const pressed = await asked.catch(() => null);
    if (question.signal.aborted) {
      if (isShown && pressed === null && !isCancelled()) push({ kind: 'notice', id: nextEventId(), text: 'question-left', ...askedTarget(request, vaultRoot) });
      return;
    }
    // A stop that came after the press still takes the allow back.
    const given = pressed === null || isCancelled() || link().terminal() !== at ? REFUSED : pressed.kind === 'refuse' ? REFUSED : pressed;
    if (given.kind === 'allow-once' || given.kind === 'allow-as-offered') {
      noteAllowedCall(allowedCallsRef.current, request, vaultRoot);
      noteDecision(request, originOf(), true);
    }
    // Known until it is over: the whole present may come again while this is on its way.
    const became = await wire.answer(ask.id, given);
    // Whether an answer that may have arrived did is only known by what follows, and the terminal shows it.
    if (became !== 'failed' || question.signal.aborted) return;
    questionsRef.current.delete(ask.id);
    if (link().terminal() === at && link().view()?.asks.some(({ id }) => id === ask.id)) askRef.current(link().view()!, ask, lostAnswers + 1);
  }, [approvalSettleMs, fixId, latest, limitOfTalk, link, noteDecision, push, refusals, setApprovedOntologyWriteTracked, vaultRoot, wire]);
  const noteHowTurnsEnded = useCallback(({ turns, lines, stands }: TalkView) => {
    const session = sessionIdRef.current!;
    const cutOff = stands === 'ended' ? turns.at(-1)?.id : undefined;
    for (const { id, ended } of turns) {
      const asked = lines.find((line) => line.turn === id && line.body.kind === 'person');
      const how = ended?.kind === 'failed' ? (ended.by === 'no-such-model' ? 'no-model' : 'failed') : ended?.kind === 'stopped' ? 'stopped' : id === cutOff && ended?.kind === 'not-told' ? 'cut-off' : null;
      if (asked && how) earlyEnds.note(session, eventsRef.current, asked.id, how);
    }
    markEndedEarly(session);
  }, [eventsRef, markEndedEarly]);
  const take = useCallback((view: TalkView, change: TalkChange | null) => {
    noteMode(view);
    if (view.hasUnheardPast && !eventsRef.current.some(({ id }) => id === UNHEARD_PAST.id)) updateEvents((rows) => [UNHEARD_PAST, ...rows]);
    const askCame = (ask: OpenAsk) => {
      if (ask.answerable === 'here' && !questionsRef.current.has(ask.id)) askRef.current(view, ask, 0);
    };
    const lineOf = (id: string) => view.lines.findLast((line) => line.id === id);
    const { book, step } = heardInTalk(bookRef.current, view, change, activeTurnRef.current !== null);
    bookRef.current = book;
    let hasBegun = step.is !== 'begins';
    const begin = () => {
      if (hasBegun || step.is !== 'begins') return;
      hasBegun = true;
      beginUnsentTurn(step.said);
      if (activeTurnRef.current === null) bookRef.current = released(bookRef.current);
    };
    if (step.is === 'begins' && step.said === null) begin();
    const draw = (line: TalkLine, before: string | null) => {
      takeLine(view, line, before);
      if (step.is === 'begins' && step.said?.line === line.id) begin();
    };
    switch (change?.kind) {
      case undefined: {
        for (const line of view.lines) draw(line, null);
        begin();
        if (isTakingUpRef.current) noteHowTurnsEnded(view);
        for (const [id, question] of questionsRef.current) if (!view.asks.some((ask) => ask.id === id)) { questionsRef.current.delete(id); question.abort(); }
        // Those of a turn that follows one that is over are told again once that is finished.
        if (step.is !== 'over') view.asks.forEach(askCame);
        break;
      }
      case 'added': draw(change.line, change.before); break;
      case 'became': draw(change.line, null); break;
      case 'grew':
      case 'step-became':
      case 'step-judged': {
        const line = lineOf(change.id);
        if (line) takeLine(view, line, null);
        break;
      }
      case 'asked': askCame(change.ask); break;
      case 'ask-over': {
        const question = questionsRef.current.get(change.id);
        questionsRef.current.delete(change.id);
        question?.abort();
        break;
      }
      default: break;
    }
    begin();
    const running = change === null || change.kind === 'turned' ? view.turns.find(({ id }) => id === bookRef.current.held?.turn) : undefined;
    const withoutUndo = running && undoRef.current ? undoRef.current.told(running) : [];
    if (withoutUndo.length > 0) updateEvents((rows) => withNotices(rows, null, withoutUndo));
    if (view.hears === 'nothing' && (change === null || change.kind === 'heard')) updateEvents((rows) => withNotices(rows, null, [NOTHING_TOLD]));
    if (view.stands === 'ended') for (const line of view.lines) if (line.body.kind === 'person' && line.turn === null) takeLine(view, line, null);
    const opensWith = bookRef.current.held?.sent;
    // The first message is typed under an id of the terminal's own once its hooks are heard; its row stands already.
    if (view.sending && opensWith && view.sending.text === opensWith.text && bookRef.current.unheard.includes(opensWith)) setTurnMessage(view.sending.id);
    const waits = waitingIn(bookRef.current, view);
    setWaiting((previous) => (previous.length === waits.length && previous.every(({ id }, at) => id === waits[at]!.id) ? previous : waits));
    if (change?.kind === 'heard' || change?.kind === 'sending-became') noteTurnUpdate(statusRef.current === 'thinking' ? Date.now() : null);
    const active = activeTurnRef.current;
    if (step.is === 'over' && !active) bookRef.current = released(bookRef.current);
    if (active?.own && step.is === 'over') {
      const { became } = step;
      link().hold();
      void Promise.allSettled([...detailsRef.current.values(), holdingRef.current]).then(() => {
        if (activeTurnRef.current !== active) return;
        if (became.kind === 'over' && became.stopReason === 'end_turn') endOwnTurn(turnSession);
        else {
          const error = became.kind === 'over' ? null : became.error;
          finishTurn(error === null ? 'cancelled' : 'failed', became.kind === 'over' ? became.stopReason : null, error);
          noteTurnUpdate(null);
          if (error !== null) failTurn(error);
          setStatusTracked(error === null ? 'ready' : 'error');
        }
        if (link().isOver()) void endTerminal().then(restingMode);
        else link().resume();
      });
    }
    // At rest it ended by itself: the rows stay, and the next message goes on.
    if ((view.stands === 'ended' || view.notBegun !== null) && activeTurnRef.current === null) {
      void endTerminal().then(restingMode);
      // It was started with no message, so no turn says why.
      if (view.notBegun !== null && !isTakingUpRef.current) {
        setRefusedTerminal(failTurn(notBegunFailure(view.notBegun)));
        setStatusTracked('error');
      }
    }
    if (change?.kind !== 'grew') setTalkView((previous) => (previous && previous.hears === view.hears && previous.stands === view.stands && previous.sending === view.sending && previous.stopping === view.stopping && previous.asks === view.asks && previous.asksFirst === view.asksFirst ? previous : view));
    listenersRef.current.forEach((listener) => listener());
  }, [beginUnsentTurn, endTerminal, eventsRef, failTurn, finishTurn, link, noteHowTurnsEnded, noteMode, noteTurnUpdate, restingMode, setStatusTracked, takeLine, turnSession, updateEvents]);

  /** Whose word the hand goes by for a message; nobody's from a panel out of sight, which shows neither its steps nor its Stop. */
  const handOf = useCallback((by: WrittenBy): WrittenBy | null => (latest.current.putAway || latest.current.isHandWithheld?.() === true ? null : by), [latest]);

  const open = useCallback(async (text: string | null, limit: TurnLimit, handFor: WrittenBy | null, abandoned: AbortSignal): Promise<void> => {
    const { mcpServers: servers, readMoreServers: readMore, systemPromptAppendix: appendix, locale: language } = latest.current;
    const more = await readMore?.();
    const hasVaultMcp = hasVaultMcpServer(servers);
    const goesOn = goesOnRef.current;
    // Atlas keeps the undo of a conversation by its first opening, and the panel finds it by its own id.
    const id = goesOn === null ? sessionIdRef.current! : crypto.randomUUID();
    if (!canOpenWith(program, { isOnAFix: fixId !== null, screenRules: appendix })) {
      areWordsBackRef.current = true;
      throw new NotSent(openFailure(NEEDS_CLAUDE_CODE), 'not_started');
    }
    const opening: TalkOpening = {
      id, folder: vaultRoot!, program, conversation: goesOn === null ? { kind: 'new' } : { kind: 'goes-on', opened: goesOn, shownIn: shownInRef.current, alsoElsewhere: isWantedHereTooRef.current }, message: text,
      instructions: instructionsFor(program, sessionSystemPrompt(hasVaultMcp, language, appendix, 'by-owner')), servers: [...(servers ?? []), ...(more ?? [])],
      mode: modeRef.current, model: modelRef.current.chosen, effort: modelRef.current.effort, limit, limitOfTalk: limitOfTalk(), keepsAsking: investigatesRef.current,
      mayHaveHand: latest.current.mayHaveHand, handFor,
      panel: panelOf(latest.current.job), run: fixId === null ? { kind: 'in-the-folder' } : { kind: 'on-a-fix', fix: fixId },
    };
    let opened: TalkOpened = { kind: 'unknown' };
    for (let asks = 0; opened.kind === 'unknown' && asks < OPENING_ASKS; asks += 1) opened = await link().open(opening);
    if (abandoned.aborted) return;
    // Nothing went out, so the words go back; one that cannot go on begins no other conversation unasked.
    if (opened.kind !== 'opened') isIdSpentRef.current = goesOn === null;
    if (opened.kind === 'refused') {
      areWordsBackRef.current = true;
      throw new NotSent(openFailure(opened.why), 'not_started');
    }
    if (opened.kind === 'unknown') throw new Error(openFailure('unknown'));
    goesOnRef.current ??= id;
    shownInRef.current = opened.terminal;
    const runsOn = opened.standsIn?.id ?? opening.model;
    if (runsOn !== null) {
      modelRef.current = withItsEffort(offered(), { ...modelRef.current, chosen: runsOn, isFixed: true });
      setChoices(choicesOf(offered(), choicesRef.current.currentModeId ?? modeRef.current, modelRef.current));
    }
    keepChosen();
    isWantedHereTooRef.current = false;
    [heldLimitRef.current, keptAskingRef.current] = [opening.limitOfTalk, opening.keepsAsking];
    setTerminal(opened.terminal);
    setHandGiven({ session: sessionIdRef.current, hand: opened.hand });
    const { standsIn } = opened;
    if (standsIn !== null) updateEvents((rows) => withNotices(rows, null, [modelStandsIn(id, standsIn)]));
    if (opened.fixCommands === 'each-asks') updateEvents((rows) => withNotices(rows, null, [FIX_COMMANDS_ASK]));
    setLongUnheard(null);
    void holdLimit();
  }, [fixId, holdLimit, keepChosen, latest, limitOfTalk, link, offered, program, setChoices, updateEvents, vaultRoot]);

  /** `text: null`: nothing is sent. One that is stopped before its terminal is there ends as soon as it is. */
  const openUnlessStopped = useCallback(async (text: string | null, limit: TurnLimit, handFor: WrittenBy | null): Promise<'opened' | 'stopped'> => {
    const goneOnFrom = goesOnRef.current;
    const abandoned = new AbortController();
    const stopped = new Promise<'stopped'>((resolve) => abandoned.signal.addEventListener('abort', () => resolve('stopped')));
    abandonOpeningRef.current = () => abandoned.abort();
    // One the person stopped before it was there ends first.
    const opening = openingRef.current ? openingRef.current.then(() => (abandoned.signal.aborted ? undefined : open(text, limit, handFor, abandoned.signal))) : open(text, limit, handFor, abandoned.signal);
    const settled = opening.catch(NOTHING).then(() => (abandoned.signal.aborted ? endTerminal() : undefined)).finally(() => {
      if (openingRef.current === settled) openingRef.current = null;
    });
    openingRef.current = settled;
    const how = await Promise.race([opening, stopped]).finally(() => { abandonOpeningRef.current = null; });
    if (how !== 'stopped') return 'opened';
    isIdSpentRef.current = goneOnFrom === null;
    return 'stopped';
  }, [endTerminal, open]);

  /** Waits for the program that was started with no message, until one can go to it. A Stop meanwhile gives the message back, and leaves the program. */
  const untilAtItsLine = useCallback(async (): Promise<void> => {
    const waits = async () => {
      const came = await unaskedRef.current;
      if (came !== null && typeof came === 'object') return came;
      if (link().terminal() !== null) await link().untilHeard();
      return 'may-go';
    };
    const takenBack = new Promise<'taken-back'>((resolve) => { takeBackWaitingRef.current = () => resolve('taken-back'); });
    const became = await Promise.race([takenBack, waits()]).finally(() => { takeBackWaitingRef.current = null; });
    if (became === 'taken-back') {
      areWordsBackRef.current = true;
      throw new NotSent('', 'not_started');
    }
    const notBegun = link().view()?.notBegun ?? null;
    if (link().isOver()) {
      await endTerminal();
      restingMode();
    }
    const failure = typeof became === 'object' ? became.failure : notBegun === null ? null : notBegunFailure(notBegun);
    if (failure === null) return;
    areWordsBackRef.current = true;
    throw new NotSent(failure, 'not_started');
  }, [endTerminal, link, restingMode]);

  const prompt = useCallback<TurnClient['prompt']>(async (_session, blocks, by) => {
    const text = blocks.map((block) => block.text).join('\n\n');
    const generation = generationRef.current;
    const isStarting = unaskedRef.current !== null || (link().terminal() !== null && (link().view()?.hears ?? 'not-yet') === 'not-yet');
    if (isStarting) await untilAtItsLine();
    if (generationRef.current !== generation) return { stopReason: 'cancelled' };
    const turn = activeTurnRef.current;
    const said = eventsRef.current.find((event) => event.id === turn?.start.userEventId);
    const sent: Sent = { id: crypto.randomUUID(), text, row: turn?.start.userEventId ?? null };
    bookRef.current = heldFor(withSent(bookRef.current, sent), sent, link().lastTurn());
    const goneOnFrom = goesOnRef.current;
    const limit = turn ? limitOfMessage(turn.start, turn.readOnly) : 'follows';
    turnLimitRef.current = limit;
    const handFor = handOf(by);
    followTurnUndo();
    let isOpening = link().terminal() === null;
    const isLimited = limit !== 'follows' || limitOfTalk() !== 'follows';
    if (!isOpening) {
      const { id } = sent;
      setTurnMessage(id);
      const says = said?.kind === 'user' && said.fromPerson ? said.text : null;
      const became = await wire.send({ terminal: link().terminal()!, id, text, says, limit, handFor });
      if (became.kind === 'refused' || became.kind === 'not-entered') {
        bookRef.current = withoutSent(bookRef.current, id);
        setTurnMessage(null);
        areWordsBackRef.current = became.kind === 'refused';
        throw new NotSent();
      }
      // The person may enter it later or never, and what comes of it is heard of as if they typed it there.
      setIsTypedOnly(became.kind === 'typed-only');
      if (became.kind === 'typed-only') return { stopReason: 'command' };
      if (became.kind === 'needs-new-start') {
        await endForNewStart();
        if (generationRef.current !== generation) return { stopReason: 'cancelled' };
        setTurnMessage(null);
        if (turn?.cancelRequested) {
          areWordsBackRef.current = true;
          throw new NotSent('', 'not_started');
        }
        updateEvents((rows) => withNotices(rows, null, [beganAgain(id)]));
        bookRef.current = heldFor(withSent(bookRef.current, sent), sent, null);
        isOpening = true;
      }
    }
    if (isOpening && await openUnlessStopped(text, limit, handFor) === 'stopped') {
      bookRef.current = withoutSent(bookRef.current, sent.id);
      areWordsBackRef.current = true;
      throw new NotSent('', 'not_started');
    }
    if (generationRef.current !== generation) return { stopReason: 'cancelled' };
    const takenBack = new Promise<'taken-back'>((resolve) => {
      takeBackUnheardRef.current = !isOpening ? null : () => {
        const view = link().view();
        if (view !== null && view.hears !== 'not-yet') return false;
        resolve('taken-back');
        return true;
      };
    });
    const became = await Promise.race([
      takenBack,
      link().untilOver((view) => commandEntered(bookRef.current, view, isOpening) ?? (isOpening ? openingNotEntered(bookRef.current, view, isLimited) : null) ?? heldBecame(bookRef.current, view)),
    ]).finally(() => { takeBackUnheardRef.current = null; });
    if (became === 'taken-back') {
      await endTerminal();
      if (generationRef.current !== generation) return { stopReason: 'cancelled' };
      restingMode();
    }
    // A stricter limit may have ended the program: that is no failure of the turn, and the limit's own answer sees to it.
    if (became !== 'taken-back' && became.kind === 'failed') await holdingRef.current;
    // A step's end may still be on its way to its row, and whoever reads the turn reads the rows.
    await Promise.allSettled(detailsRef.current.values());
    if (generationRef.current !== generation) return { stopReason: 'cancelled' };
    if (link().isOver()) {
      await endTerminal();
      restingMode();
    }
    if (became !== 'taken-back' && became.kind === 'not-entered') {
      bookRef.current = withoutSent(bookRef.current, sent.id);
      setTurnMessage(null);
      throw new NotSent();
    }
    if (became === 'taken-back' || became.kind === 'not-begun') {
      bookRef.current = withoutSent(bookRef.current, sent.id);
      goesOnRef.current = goneOnFrom;
      isIdSpentRef.current = goneOnFrom === null;
      areWordsBackRef.current = true;
      throw new NotSent(became === 'taken-back' ? '' : became.error, 'not_started');
    }
    if (became.kind === 'failed') throw new Error(became.error);
    return { stopReason: became.stopReason };
  }, [endForNewStart, endTerminal, eventsRef, followTurnUndo, handOf, limitOfMessage, limitOfTalk, link, openUnlessStopped, restingMode, untilAtItsLine, updateEvents, wire]);

  const readStep = useCallback(async (id: string) => {
    const at = link().terminal();
    if (at === null) return null;
    const read = await wire.step(at, id);
    return read === 'unread' ? null : read;
  }, [link, wire]);

  /** Ends those that run in the folder and that no panel has open, so that no second agent begins beside one. */
  const endUnseen = useCallback(async (unseen: ReturnType<typeof unseenOf>) => {
    const ended = await Promise.all(unseen.map(async (talk) => {
      try {
        const left = await wire.leftRunning(talk.terminal);
        await wire.end(talk.terminal);
        if (left.kind === 'commands') latest.current.onWorkEnded?.(true);
        return [talk];
      } catch (failure) {
        reportWebviewError('unhandledrejection', failure);
        return [];
      }
    }));
    return ended.flat();
  }, [latest, wire]);

  /** Shows what was said in `id` before, and goes on hearing it where its agent runs. `false`: the panel left meanwhile. */
  const takeUp = useCallback(async (id: string): Promise<boolean> => {
    takingUpRef.current = id;
    const generation = generationRef.current;
    const hasLeft = () => generationRef.current !== generation || disposedRef.current;
    const shown = await wire.show({ folder: vaultRoot!, fix: fixId }, panelOf(latest.current.job), id);
    if (hasLeft()) return false;
    isTakingUpRef.current = true;
    if (shown !== 'lost') [shownInRef.current, turnLimitRef.current] = [shown.terminal, shown.limit];
    const isHeard = shown !== 'lost' && await link().join(shown.terminal);
    isTakingUpRef.current = false;
    if (hasLeft()) return false;
    if (!isHeard) {
      link().forget();
      updateEvents(() => [UNHEARD_PAST]);
    } else if (link().terminal() !== null && !link().isOver()) {
      setTerminal(link().terminal());
      void holdLimit();
    }
    takingUpRef.current = null;
    return true;
  }, [fixId, holdLimit, latest, link, updateEvents, vaultRoot, wire]);

  const readModels = useCallback(async () => {
    if (vaultRoot !== null) await modelsTold.ask(wire, program, vaultRoot);
  }, [program, vaultRoot, wire]);
  useEffect(() => modelsTold.subscribe(() => {
    if (disposedRef.current) return;
    const { chosen, isFixed } = modelRef.current;
    // One that runs with it keeps it; at rest the next start names no model that the account is known to lack.
    const mayStand = isFixed && (link().terminal() !== null || vaultRoot === null || !modelsTold.isKnown(program, vaultRoot));
    if (!mayStand && knownModel(offered(), chosen) === null) modelRef.current = { ...modelRef.current, chosen: null };
    modelRef.current = withItsEffort(offered(), modelRef.current);
    setChoices(choicesOf(offered(), choicesRef.current.currentModeId ?? modeRef.current, modelRef.current));
  }), [link, offered, program, setChoices, vaultRoot]);
  /** What a conversation begins with (`null`), or goes on with. */
  const chosenFor = useCallback((talk: string | null): ModelOfTalk => {
    if (!rememberChoices) return NO_MODEL;
    const kept = talk === null
      ? { model: preferredConversationModel(rememberedModel(vaultRoot, runtimeId), runtimeId, readAgentDefaults().conversation), effort: rememberedEffort(vaultRoot, runtimeId), hasRun: false }
      : chosenInTalk(talk);
    if (kept === null) return NO_MODEL;
    const { model: id, effort, hasRun } = kept;
    // Atlas starts no program with a model it lacks, so a name goes on while the program was not heard yet.
    const chosen = vaultRoot !== null && !modelsTold.isKnown(program, vaultRoot) && id !== NO_MODEL_NAMED ? id : knownModel(offered(), id);
    return withItsEffort(offered(), { chosen, isFixed: hasRun && chosen !== null, effort });
  }, [offered, program, rememberChoices, runtimeId, vaultRoot]);
  /** `onlyShows`: another conversation holds the folder, so the rows of before stand and nothing starts or ends. */
  const startNow = useCallback(async (generation: number, onlyShows = false) => {
    // A panel put back at once would else be set to rest by the end of the last one.
    await stoppingRef.current;
    if (!onlyShows) await showingRef.current;
    // One that an end overtook leaves the folder to the start after that.
    if (generationRef.current !== generation || vaultRoot === null || disposedRef.current || latest.current.folderHeld !== onlyShows || statusRef.current !== 'idle' || (onlyShows && sessionIdRef.current !== null)) return;
    setError(null);
    // One whose start was cut off by an end is begun over.
    if (takingUpRef.current !== null && takingUpRef.current === sessionIdRef.current) {
      openTalks.leave(takingUpRef.current);
      nextRef.current = takingUpRef.current;
      sessionIdRef.current = null;
    }
    takingUpRef.current = null;
    if (sessionIdRef.current === null) {
      const { resumeFirst: first, resumeLatest: wantsLatest, job: ofJob } = latest.current;
      setIsRejoining(!onlyShows && (nextRef.current != null || first !== null || wantsLatest || ofJob !== null));
      const ahead = talkPickedAhead(vaultRoot, runtimeId);
      const picked = nextRef.current !== undefined ? nextRef.current : ahead ?? first;
      const kept = !onlyShows && picked !== null ? await openTalks.letGo(picked) : null;
      const { here, all } = await readPast();
      // Another start, or an end, came meanwhile.
      if (generationRef.current !== generation || disposedRef.current || statusRef.current !== 'idle' || sessionIdRef.current !== null) return;
      const wished = nextRef.current !== undefined ? nextRef.current : here.talks.some(({ id }) => id === ahead) ? ahead! : here.talks.some(({ id }) => id === first) ? first : wantsLatest || ofJob !== null ? latestOf(here, ofJob, openTalks.isOpen) : null;
      const row = wished === null || openTalks.isOpen(wished) ? undefined : here.talks.find(({ id }) => id === wished);
      const unseen = unseenOf(all, row?.id ?? null, openTalks.isOpen);
      if (onlyShows && (row === undefined || row.runs || unseen.length > 0)) return;
      nextRef.current = undefined;
      setIsRejoining(row?.runs ?? false);
      setBeginsBlank(row === undefined);
      const id = row?.id ?? crypto.randomUUID();
      openTalks.hold(id, letGoRef.current);
      sessionIdRef.current = id;
      goesOnRef.current = row?.id ?? null;
      investigatesRef.current = row?.keepsAsking ?? false;
      const own = chosenFor(row?.id ?? null);
      const before = hasChosenRef.current && row?.runs === false ? modelRef.current : NO_MODEL;
      hasChosenRef.current = false;
      modelRef.current = withItsEffort(offered(), { chosen: before.chosen ?? own.chosen, isFixed: before.chosen === null && own.isFixed, effort: before.effort ?? own.effort });
      if (before !== NO_MODEL) keepChosen();
      restingMode();
      bookRef.current = NO_TURNS;
      link().takesUp(null);
      // A start that is cut off here begins with the same one again.
      takingUpRef.current = row?.id ?? null;
      const endedUnseen = await endUnseen(unseen);
      if (generationRef.current !== generation || disposedRef.current) return;
      if (row) {
        // Claude Code brings plan mode back as it goes on; Atlas names the person's own mode once they pick that.
        modeRef.current = row.plans === true ? 'plan' : 'the-persons';
        restingMode();
        if (!(await takeUp(row.id))) return;
        if (row.goesOn !== 'may-go-on') setError(openFailure(CANNOT_GO_ON));
      } else if (kept !== null) push({ kind: 'notice', id: nextEventId(), text: NOTICE_OF_KEPT[kept] });
      else if (first !== null && !wantsLatest) push({ kind: 'notice', id: nextEventId(), text: 'not-reopened' });
      for (const { id: ended, words } of endedUnseen) push({ kind: 'notice', id: `unseen-${ended}`, text: 'talk-unseen-ended', detail: words });
    }
    if (onlyShows) {
      isOnlyShownRef.current = true;
      return;
    }
    if (isOnlyShownRef.current) {
      isOnlyShownRef.current = false;
      const { all } = await readPast();
      if (generationRef.current !== generation || disposedRef.current) return;
      const ended = await endUnseen(unseenOf(all, sessionIdRef.current, openTalks.isOpen));
      if (generationRef.current !== generation || disposedRef.current) return;
      for (const { id, words } of ended) push({ kind: 'notice', id: `unseen-${id}`, text: 'talk-unseen-ended', detail: words });
    }
    setIsRejoining(false);
    if (statusRef.current === 'idle') setStatusTracked('ready');
  }, [chosenFor, endUnseen, keepChosen, latest, link, offered, push, readPast, restingMode, runtimeId, setStatusTracked, takeUp, vaultRoot]);
  const start = useCallback((): Promise<void> => {
    const generation = generationRef.current;
    if (startingRef.current?.runtimeId === runtimeId && startingRef.current.generation === generation) return startingRef.current.starts;
    const starts = startNow(generation).finally(() => { if (startingRef.current?.starts === starts) startingRef.current = null; });
    startingRef.current = { runtimeId, generation, starts };
    return starts;
  }, [runtimeId, startNow]);
  const showKeptTalk = useCallback((): void => {
    showingRef.current = startNow(generationRef.current, true).catch(NOTHING);
  }, [startNow]);

  const readKeptTalk = useCallback(async (): Promise<KeptTalk> => {
    if (vaultRoot === null) return 'none';
    const { job: ofJob } = latest.current;
    const all = await wire.list({ folder: vaultRoot, fix: fixId });
    // A start that runs beside this has taken the talk already.
    const isElsewhere = (id: string) => id !== sessionIdRef.current && openTalks.isOpen(id);
    const kept = latestOf(forPanelOf(program, ofJob, all), ofJob, isElsewhere);
    if (kept === null) return 'none';
    return unseenOf(all, kept, openTalks.isOpen).length === 0 ? 'goesOn' : 'endsAnother';
  }, [fixId, latest, program, vaultRoot, wire]);

  const commandRuns = useCallback(async () => await leftRunning() === true, [leftRunning]);

  const stopNow = useCallback(async (asked: boolean, running: boolean | null | Promise<boolean | null>) => {
    cutOffAllowedCalls(allowedCallsRef.current, push);
    allowedCallsRef.current.clear();
    finishTurn('cancelled', 'session_closed');
    generationRef.current += 1;
    setIsRejoining(false);
    closeOpenReceipts();
    setApprovedOntologyWriteTracked(null);
    setReportedPlan(null);
    noteTurnUpdate(null);
    const hadTerminal = link().terminal() !== null || openingRef.current !== null;
    abandonOpeningRef.current?.();
    const endedWork = await running;
    // One that was still opening is ended as soon as it is there.
    if (openingRef.current) await openingRef.current;
    await endTerminal();
    if (hadTerminal && endedWork !== false) latest.current.onWorkEnded?.(endedWork === true);
    setStatusTracked('idle');
  }, [closeOpenReceipts, endTerminal, finishTurn, latest, link, noteTurnUpdate, push, setApprovedOntologyWriteTracked, setStatusTracked]);

  const stop = useCallback((asked = false, running: boolean | null | Promise<boolean | null> = asked ? false : leftRunning()): Promise<void> => {
    const stopping = stopNow(asked, running);
    stoppingRef.current = stopping.catch(NOTHING);
    return stopping;
  }, [leftRunning, stopNow]);

  /** `undefined` leaves it to the panel which conversation comes next. */
  const leaveFor = useCallback(async (next: string | null | undefined, asked?: boolean) => {
    setStatusTracked('starting');
    await stop(asked);
    if (sessionIdRef.current !== null) openTalks.leave(sessionIdRef.current);
    if (clearedIntoRef.current !== null) openTalks.leave(clearedIntoRef.current);
    setClearedInto(clearedIntoRef.current = null);
    updateEvents(() => []);
    sessionIdRef.current = null;
    goesOnRef.current = null;
    shownInRef.current = null;
    isWantedHereTooRef.current = false;
    latestUserRequestRef.current = null;
    lastTurnRef.current = null;
    investigatesRef.current = false;
    isIdSpentRef.current = false;
    bookRef.current = NO_TURNS;
    setApprovedOntologyWriteTracked(null);
    setError(null);
    setRetriedError(null);
    nextRef.current = next;
    setBeginsBlank(next === null);
    setSessionId(null);
  }, [setApprovedOntologyWriteTracked, setStatusTracked, stop, updateEvents]);
  const switchSession = useCallback(async (next: string | null, asked?: boolean) => {
    const pick = (pickRef.current += 1);
    const isLast = () => pickRef.current === pick && !disposedRef.current;
    const isOwn = next === sessionIdRef.current || next === clearedIntoRef.current;
    let kept: WhyKept | null = null;
    if (next !== null && !isOwn) {
      isAskingForPickRef.current = true;
      if (activeTurnRef.current === null && statusRef.current !== 'starting') {
        restsAtRef.current = statusRef.current;
        setStatusTracked('starting');
      }
      kept = await openTalks.letGo(next, isLast);
      // A later pick goes on from here.
      if (!isLast()) return;
    }
    const restedAt = restsAtRef.current;
    restsAtRef.current = null;
    isAskingForPickRef.current = false;
    if (kept !== null) {
      pickRef.current -= 1;
      if (restedAt !== null && statusRef.current === 'starting') setStatusTracked(restedAt);
      push({ kind: 'notice', id: nextEventId(), text: NOTICE_OF_KEPT[kept] });
      return;
    }
    await leaveFor(next, asked);
    if (isLast()) await start();
  }, [leaveFor, push, setStatusTracked, start]);
  useEffect(() => {
    const isAtWork = () => {
      const view = link().view();
      // A turn that began before this page took the conversation up is told by its terminal alone.
      const worksThere = view !== null && link().terminal() !== null && !link().isOver() && (view.stands === 'works' || view.stands === 'asks' || view.stands === 'asks-elsewhere');
      return worksThere || activeTurnRef.current !== null || openAsksRef.current > 0;
    };
    giveAwayRef.current = async (isWanted) => {
      await startingRef.current?.starts;
      if (isAtWork()) return 'at-work';
      if (latest.current.folderHeld) return 'folder-held';
      const leftWork = await leftRunning();
      if (leftWork === null) return 'not-known';
      if (leftWork || isAtWork() || !isWanted()) return 'at-work';
      const wasUp = statusRef.current !== 'idle';
      await leaveFor(null);
      push({ kind: 'notice', id: nextEventId(), text: 'talk-went-elsewhere' });
      if (wasUp) void start();
      return null;
    };
  }, [latest, leaveFor, leftRunning, link, push, start]);
  const reopen = useCallback(async (asked?: boolean) => {
    setStatusTracked('starting');
    await stop(asked);
    await start();
  }, [setStatusTracked, start, stop]);
  const retry = useCallback(async () => {
    if (statusRef.current === 'starting') return;
    setRetriedError(error);
    await reopen();
    if (sessionIdRef.current !== null) markEndedEarly(sessionIdRef.current);
  }, [error, markEndedEarly, reopen]);
  const restOn = useCallback((next: string): Promise<void> | null => {
    if (activeTurnRef.current || openAsksRef.current > 0 || (clearedIntoRef.current ?? sessionIdRef.current) === next) return null;
    updateEvents(() => []);
    return leaveFor(next);
  }, [leaveFor, updateEvents]);

  /** An opening by the conversation's own id that became none leaves the id to nobody. */
  const replaceSpentId = useCallback(() => {
    const spent = sessionIdRef.current;
    if (!isIdSpentRef.current || spent === null) return;
    isIdSpentRef.current = false;
    openTalks.leave(spent);
    sessionIdRef.current = crypto.randomUUID();
    openTalks.hold(sessionIdRef.current, letGoRef.current);
    setSessionId(sessionIdRef.current);
  }, []);
  const openUnasked = useCallback(async (): Promise<'opened' | 'stopped' | { failure: string }> => {
    const generation = generationRef.current;
    const isLeft = () => generationRef.current !== generation || disposedRef.current;
    try {
      await choosingRef.current;
      return isLeft() ? 'stopped' : await openUnlessStopped(null, 'follows', null);
    } catch (thrown) {
      if (isLeft()) return 'stopped';
      const failure = thrown instanceof Error ? thrown.message : String(thrown);
      // A message that waits for it says so itself.
      if (activeTurnRef.current === null) {
        setRefusedTerminal(failTurn(failure));
        setStatusTracked('error');
      }
      return { failure };
    } finally {
      if (activeTurnRef.current === null) replaceSpentId();
    }
  }, [failTurn, openUnlessStopped, replaceSpentId, setStatusTracked]);
  const openTerminal = useCallback(async (): Promise<boolean> => {
    if (unaskedRef.current === null) {
      if (link().terminal() !== null) return true;
      if (statusRef.current === 'starting' || statusRef.current === 'idle' || activeTurnRef.current !== null) return false;
      setError(null);
      setStatusTracked('ready');
      const opening = openUnasked().finally(() => { if (unaskedRef.current === opening) unaskedRef.current = null; });
      unaskedRef.current = opening;
    }
    return await unaskedRef.current === 'opened';
  }, [link, openUnasked, setStatusTracked]);

  const sendInternal = useCallback(async (text: string, guard?: InvestigationSendGuard, shown?: string, author?: WrittenBy, takes?: () => boolean, giveBack?: (to?: 'box') => void): Promise<boolean> => {
    if (statusRef.current === 'starting' || statusRef.current === 'idle' || isAskingForPickRef.current) return false;
    setError(null);
    setRefusedTerminal(null);
    areWordsBackRef.current = false;
    try {
      const isSent = await sendTurn(text, guard, turnSession, shown, author, takes);
      if (!isSent && areWordsBackRef.current) giveBack?.('box');
      return isSent;
    } finally {
      replaceSpentId();
      link().resume();
    }
  }, [link, replaceSpentId, turnSession]);
  const send = useCallback((text: string, shown?: string, author?: WrittenBy, takes?: () => boolean, giveBack?: (to?: 'box') => void) => sendInternal(text, undefined, shown, author, takes, giveBack), [sendInternal]);
  const sendInvestigation = useCallback(async (text: string, guard: InvestigationSendGuard, shown?: string) => {
    const before = investigatesRef.current;
    investigatesRef.current = true;
    const isSent = await sendInternal(text, guard, shown);
    if (!isSent && !before) {
      investigatesRef.current = false;
      void holdLimit();
    }
    return isSent;
  }, [holdLimit, sendInternal]);
  const queue = useCallback(async (text: string): Promise<boolean> => {
    const at = link().terminal();
    if (at === null) return false;
    const sent: Sent = { id: crypto.randomUUID(), text, row: null };
    const { id } = sent;
    bookRef.current = withSent(bookRef.current, sent);
    const showWaiting = () => {
      const view = link().view();
      if (view) setWaiting(waitingIn(bookRef.current, view));
    };
    showWaiting();
    const became = await wire.send({ terminal: at, id, text, says: text, limit: 'follows', handFor: handOf('person') });
    // The end of its terminal, where that came first, gave it back already.
    const isLeft = (became.kind === 'refused' || became.kind === 'needs-new-start') && link().terminal() === at;
    if (isLeft || became.kind === 'not-entered') bookRef.current = withoutSent(bookRef.current, id);
    if (became.kind === 'typed-only' || became.kind === 'command-entered') {
      bookRef.current = { ...bookRef.current, unheard: bookRef.current.unheard.map((one) => (one.id === id ? { ...one, isInTerminal: became.kind === 'typed-only' ? 'typed' : 'entered' } : one)) };
      setIsTypedOnly(became.kind === 'typed-only');
    }
    showWaiting();
    return !isLeft;
  }, [handOf, link, wire]);

  const restsToChange = useCallback((shows: () => void): Promise<void> => {
    changingModeRef.current += 1;
    // A program that is on its way would come with what was chosen before.
    abandonOpeningRef.current?.();
    const changing = (openingRef.current?.then(endTerminal) ?? endTerminal()).then(shows).finally(() => {
      changingModeRef.current -= 1;
      if (choosingRef.current === changing) choosingRef.current = null;
    });
    choosingRef.current = changing;
    return changing;
  }, [endTerminal]);
  /** Claude Code takes another mode from its start only, so at rest it ends, and goes on in that one at the next message. */
  const chooseMode = useCallback(async (mode: string) => {
    if (!isOpenMode(mode) || activeTurnRef.current || mode === choicesRef.current.currentModeId) return;
    modeRef.current = mode;
    await restsToChange(() => setChoices(choicesOf(offered(), mode, modelRef.current)));
  }, [offered, restsToChange, setChoices]);

  /**
   * By the call of its next start, which holds for this conversation alone: the program's own `/model` would
   * write the person's settings.
   */
  const chooseAnswer = useCallback(async (next: ModelOfTalk) => {
    modelRef.current = withItsEffort(offered(), next);
    hasChosenRef.current = sessionIdRef.current === null;
    keepChosen();
    await restsToChange(restingMode);
  }, [keepChosen, offered, restingMode, restsToChange]);
  const takeModel = useCallback(async (id: string) => {
    const chosen = knownModel(offered(), id);
    if (activeTurnRef.current || id === choicesRef.current.currentModelId || (id !== NO_MODEL_NAMED && chosen === null)) return;
    if (rememberChoices && vaultRoot !== null) rememberModel(vaultRoot, runtimeId, chosen ?? NO_MODEL_NAMED);
    await chooseAnswer({ ...modelRef.current, chosen });
  }, [chooseAnswer, offered, rememberChoices, runtimeId, vaultRoot]);
  const ahead = usePickedAhead(putAway && !sendsLeftWords ? null : vaultRoot, runtimeId);
  const aheadModel = ahead.of?.model;
  /** While a pick still waits for this conversation, as when its folder is held, the next one takes its place. */
  const chooseModel = useCallback(async (id: string) => {
    if (aheadModel !== undefined && vaultRoot !== null) pickAhead(vaultRoot, runtimeId, { ...ahead.of, model: id === NO_MODEL_NAMED ? null : id });
    else await takeModel(id);
  }, [ahead.of, aheadModel, runtimeId, takeModel, vaultRoot]);
  const chooseEffort = useCallback(async (effort: string | null) => {
    if (activeTurnRef.current || effort === modelRef.current.effort || (effort !== null && !choicesRef.current.efforts.includes(effort))) return;
    if (rememberChoices && vaultRoot !== null) rememberEffort(vaultRoot, runtimeId, effort);
    await chooseAnswer({ ...modelRef.current, effort });
  }, [chooseAnswer, rememberChoices, runtimeId, vaultRoot]);
  useEffect(() => {
    if (ahead.of === null || status !== 'ready') return;
    ahead.take();
    // One that runs with a chosen model keeps it as it goes on.
    if (aheadModel !== undefined && (aheadModel !== null || !modelRef.current.isFixed)) void takeModel(aheadModel ?? NO_MODEL_NAMED);
  }, [ahead, aheadModel, status, takeModel]);

  const rest = useCallback(async () => {
    if (activeTurnRef.current || openAsksRef.current > 0) return;
    await endTerminal();
    restingMode();
  }, [endTerminal, restingMode]);
  const { stays, leftNothing, look } = useIdleStop({
    isIdle: (putAway || isFolderWanted) && terminal !== null && (status === 'ready' || status === 'error') && pending === null && waiting.length === 0, leftAtRest, onlyLooks: !putAway, whatRuns: leftRunning, wasTold: isToldOfCommands, end: rest,
  });
  const staysFor = useMemo<StaysFor | null>(() => stays && { work: stays, commands, end: () => void (putAway ? stop(true) : rest()), look }, [commands, look, putAway, rest, stays, stop]);

  useLayoutEffect(() => {
    takeRef.current = take;
    askRef.current = (view, ask, lostAnswers) => {
      const answering = answerAsk(view, ask, lostAnswers).finally(() => answeringRef.current.delete(answering));
      answeringRef.current.add(answering);
    };
    reopenRef.current = reopen;
    turnReadOnlyRef.current = turnReadOnly;
    turnOutlivesScreenRef.current = turnOutlivesScreen;
    onToolSettledRef.current = onToolSettled;
    promptRef.current = prompt;
  }, [answerAsk, onToolSettled, prompt, reopen, take, turnOutlivesScreen, turnReadOnly]);
  useEffect(() => {
    void holdLimit();
  }, [askBeforeEveryWrite, asksEachWrite, holdLimit]);

  const stopRef = useRef(NOTHING);
  const leaveRef = useRef(NOTHING);
  useLayoutEffect(() => {
    stopRef.current = () => void stop();
    leaveRef.current = () => void leaveFor(undefined);
  }, [leaveFor, stop]);
  // A conversation is of one folder, one tool and one fix: a panel that stays while one of them changes leaves it.
  const placeRef = useRef({ runtimeId, vaultRoot, fixId });
  useEffect(() => {
    const before = placeRef.current;
    placeRef.current = { runtimeId, vaultRoot, fixId };
    if (before.runtimeId !== runtimeId || before.vaultRoot !== vaultRoot || before.fixId !== fixId) leaveRef.current();
  }, [fixId, runtimeId, vaultRoot]);
  useEffect(() => {
    disposedRef.current = false;
    return () => {
      disposedRef.current = true;
      stopRef.current();
      for (const id of [sessionIdRef.current, clearedIntoRef.current]) if (id !== null) openTalks.leave(id);
    };
  }, []);

  /** A program that stands at its line need say nothing before a message. */
  const isUnheard = terminal === null ? null : talkView === null || talkView.hears === 'not-yet' ? 'start' : talkView.hears === 'at-its-line' && status === 'thinking' ? 'message' : null;
  useTimeout(() => setLongUnheard('start'), isUnheard === 'start' ? { after: LONG_UNHEARD_MS } : null);
  useTimeout(() => setLongUnheard('message'), isUnheard === 'message' ? { after: LONG_UNHEARD_MS } : null);
  const isLongUnheard = isUnheard !== null && longUnheard === isUnheard;
  const heard = useMemo<SessionTalk['heard']>(() => ({
    subscribe: (listener) => {
      listenersRef.current.add(listener);
      return () => void listenersRef.current.delete(listener);
    },
    read: () => ({ talk: linkRef.current?.view() ?? null }),
  }), []);
  const talk = useMemo<SessionTalk>(() => ({
    program, terminal, openTerminal, isTerminalRefused: error !== null && error === refusedTerminal, isRejoining, beginsBlank, hand: handGiven !== null && handGiven.session === sessionId ? handGiven.hand : null,
    needs: terminal === null ? null : talkView === null ? (isLongUnheard ? 'unheard' : null) : needsTerminalOf(talkView, isLongUnheard) ?? (isTypedOnly && talkView.stands !== 'ended' ? 'typed' : null),
    command: talkView?.sending?.state.kind === 'command-entered' ? talkView.sending.id : null,
    view: talkView, turnMessage, waiting, heard, queue,
    shows: clearedInto ?? sessionId, goOnHereToo: () => void (isWantedHereTooRef.current = true), readModels: () => void readModels(),
  }), [beginsBlank, clearedInto, error, handGiven, heard, isLongUnheard, isRejoining, isTypedOnly, openTerminal, program, queue, readModels, refusedTerminal, sessionId, talkView, terminal, turnMessage, waiting]);
  const sessions = useMemo(() => summariesOf(past, vaultRoot ?? ''), [past, vaultRoot]);
  const shownChoices = useMemo(() => withCurrent(aheadModel === undefined ? choices : choicesOf(
    offered(), choices.currentModeId ?? 'the-persons', withItsEffort(offered(), { chosen: knownModel(offered(), aheadModel ?? NO_MODEL_NAMED), isFixed: false, effort: choices.currentEffort }),
  )), [aheadModel, choices, offered]);

  return {
    status, sessionId, isUp: terminal !== null, staysFor, leftNothing, lastTurnUpdateAt, events, activeTurnReadOnly, activeTurnOutlivesScreen, turnStopping, error,
    failedAgain: error !== null && retriedError !== null && isSameTrouble(retriedError, error),
    pending, approvedOntologyWrite, sessions, sessionsUnreadable: !past.isWhole, choices: shownChoices, reportedPlan,
    writesWithoutCard: askBeforeEveryWrite ? false : null,
    chooseModel, chooseEffort, chooseMode, start, readKeptTalk, showKeptTalk, send, sendInvestigation, cancel: stopTurn, stopTurn, stop, leftRunning, readStep,
    commandRuns, commands, switchSession, reopen, retry, restOn, talk,
  };
}
