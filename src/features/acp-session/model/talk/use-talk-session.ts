import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocale } from 'use-intl';

import type { OpenAsk, SaidToAnswer, TalkChange, TalkLine, TalkMode, TalkView } from '@/shared/contract/task-asks';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import type { AcpWorkReceipt } from '@/shared/lib/meaning-transition/acp-work-receipt';
import { readAskBeforeEveryWrite, useAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';
import { deadline, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

import { nextEventId, type AcpEvent, type AcpSessionStatus } from '../conversation/acp-events';
import { useDrawnEvents } from '../conversation/use-drawn-events';
import { useIdleStop } from '../idle-stop';
import type { InvestigationSendGuard } from '../investigation/guard';
import { readReportedPlan, type ReportedPlan } from '../investigation/reported-plan';
import { askedTarget } from '../permissions/asked-target';
import { askPermission, isPromise, type AcpAutoDecision, type PendingPermission } from '../permissions/ask-permission';
import { NATIVE_ORGANIZATION_JUDGE } from '../permissions/native-organization-judge';
import type { AcpPermissionRequest } from '../permissions/permission-request';
import { refuseOpenAsk } from '../permissions/refuse-open-ask';
import { ASKS, requestVerdict } from '../permissions/request-verdict';
import { sessionSystemPrompt } from '../runtime-wiring/vault-handoff-prompt';
import { hasVaultMcpServer } from '../runtime-wiring/vault-mcp-server';
import { askingChoices, isInAskingMode, type AcpSessionChoices } from '../session-choices/acp-session-choices';
import { modeKeepsGate } from '../session-choices/mode-safety';
import { withoutErrorEcho } from '../trouble/error-echo';
import { isSameTrouble, MODE_FAILED } from '../trouble/acp-trouble';
import { turnEventsSnapshot, type AcpTurnCompletion, type ActiveTurn, type PastTurn } from '../turns/acp-turn';
import { cutOffAllowedCalls, forgetEndedCalls, noteAllowedCall, type AllowedCalls } from '../turns/allowed-calls';
import { noteEndedEarly, withEndedEarlyMarks } from '../turns/ended-early';
import { beginOwnTurn, endOwnTurn, NotSent, sendTurn, type RequestAuthor, type TurnClient, type TurnSendSession } from '../turns/send-turn';
import { settleCall, TERMINAL_TOOL_STATES } from '../turns/settled-call';
import { beforeTurnWrite, finishTurnUndo, noteTurnUndoTool, settleTurnUndoTool } from '../turns/turn-undo';
import type { StaysFor, UseAcpSessionOptions, UseSession } from '../use-acp-session';
import { endedReceipt } from '../work-receipts/work-receipt';
import { answersAll, CHOSEN, REFUSE, requestOf } from './ask-of-talk';
import { pastTalks } from './past-talks';
import { isPlanStep, planEntriesOf, readsDetail, rowOf, UNHEARD_PAST, withRow } from './rows-of-talk';
import type { SessionTalk } from './session-talk';
import { answerOf, needsTerminalOf, openFailure, turnSince } from './standing-of-talk';
import { createTalkLink, type TalkLink } from './talk-link';
import type { TalkWire } from './talk-contract';

/** After this long without a word, Claude Code most likely asks its first question, which only its terminal shows. */
export const LONG_UNHEARD_MS = 6_000;
export const TURN_STOP_GRACE_MS = 5_000;
const NO_COMMANDS: readonly string[] = [];
const NOTHING = () => {};

type OpenMode = 'default' | 'plan';
const TALK_MODE: Readonly<Record<OpenMode, TalkMode>> = { default: 'asks', plan: 'plans' };
const isOpenMode = (mode: string | null): mode is OpenMode => mode === 'default' || mode === 'plan';
const MODES: AcpSessionChoices['modes'] = (['default', 'plan'] as const).map((id) => ({ id, name: id, description: null }));

const choicesOf = (currentModeId: string, currentModelId: string | null): AcpSessionChoices => ({
  models: [], currentModelId, modes: MODES, currentModeId, unverifiedModeIds: [], droppedModeCount: 0,
});

/**
 * A conversation with the person's own Claude Code, which runs in a terminal of Atlas: its rows come from
 * the talk Atlas hears of it, and each question is answered through that talk. The screens' rules, the
 * verdict and the undo are the ones of every conversation. The first message opens the terminal, so a
 * panel that is only looked at starts nothing.
 */
export function useTalkSession({
  runtimeId, vaultRoot, mcpServers, readMoreServers, approvalSettleMs = 0, onWorkReceipt, onTurnStarted, captureTaskBaseline, undoableTurns = false,
  autoDecide, turnReadOnly, turnOutlivesScreen, onToolSettled, systemPromptAppendix = null, resumeLatest = false, resumeFirst = null, standsApart = false,
  putAway = false, leftAtRest = false, onWorkEnded, rememberChoices = false, fixId = null, folderHeld = false,
}: UseAcpSessionOptions, wire: TalkWire): ReturnType<UseSession> & { talk: SessionTalk } {
  const locale = useLocale();
  const askBeforeEveryWrite = useAskBeforeEveryWrite();
  const latest = useLatestRef({ autoDecide, turnReadOnly, turnOutlivesScreen, onToolSettled, onWorkReceipt, onWorkEnded, readMoreServers, resumeLatest, resumeFirst, standsApart, folderHeld, systemPromptAppendix, mcpServers, locale });
  const currentTurnScopeRef = useRef({ runtimeId, vaultRoot });
  useLayoutEffect(() => {
    currentTurnScopeRef.current = { runtimeId, vaultRoot };
  }, [runtimeId, vaultRoot]);

  const { events, eventsRef, lastTurnUpdateAt, drawText, noteTurnUpdate, updateEvents, joinText } = useDrawnEvents(putAway);
  const [status, setStatus] = useState<AcpSessionStatus>('idle');
  const statusRef = useRef<AcpSessionStatus>('idle');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retriedError, setRetriedError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingPermission | null>(null);
  const [approvedOntologyWrite, setApprovedOntologyWrite] = useState<AcpPermissionRequest | null>(null);
  const [activeTurnReadOnly, setActiveTurnReadOnly] = useState(false);
  const [activeTurnOutlivesScreen, setActiveTurnOutlivesScreen] = useState(false);
  const [turnStopping, setTurnStopping] = useState(false);
  const [reportedPlan, setReportedPlan] = useState<ReportedPlan | null>(null);
  const [choices, setChoicesState] = useState(() => choicesOf('default', null));
  const choicesRef = useRef(choices);
  const [terminal, setTerminal] = useState<string | null>(null);
  const [talkView, setTalkView] = useState<TalkView | null>(null);
  const [turnMessage, setTurnMessage] = useState<string | null>(null);
  const [isLongUnheard, setIsLongUnheard] = useState(false);
  const [isTypedOnly, setIsTypedOnly] = useState(false);
  const [sessions, setSessions] = useState<ReturnType<typeof pastTalks.listed>>([]);

  const listenersRef = useRef(new Set<() => void>());
  const linkRef = useRef<TalkLink | null>(null);
  const activeTurnRef = useRef<ActiveTurn | null>(null);
  const lastTurnRef = useRef<PastTurn | null>(null);
  const generationRef = useRef(0);
  const disposedRef = useRef(false);
  const changingModeRef = useRef(0);
  const openAsksRef = useRef(0);
  const askChainRef = useRef<Promise<unknown>>(Promise.resolve());
  const sessionConsentRef = useRef(false);
  const gateOffRef = useRef(false);
  const latestUserRequestRef = useRef<string | null>(null);
  const pendingResolverRef = useRef<((optionId: string | null) => void) | null>(null);
  const permissionDecisionTimerRef = useRef<CancelDelay | null>(null);
  const turnStopTimerRef = useRef<CancelDelay | null>(null);
  const approvedOntologyWriteRef = useRef<AcpPermissionRequest | null>(null);
  const approvedReceiptsRef = useRef(new Map<string, { toolCallId: string | null; receipt: AcpWorkReceipt }>());
  const allowedCallsRef = useRef<AllowedCalls>(new Map());
  const turnReadOnlyRef = useRef<UseAcpSessionOptions['turnReadOnly']>(undefined);
  const turnOutlivesScreenRef = useRef<UseAcpSessionOptions['turnOutlivesScreen']>(undefined);
  const autoDecideRef = useRef<UseAcpSessionOptions['autoDecide']>(undefined);
  const onToolSettledRef = useRef<UseAcpSessionOptions['onToolSettled']>(undefined);
  /** The last opening of this conversation, by which it goes on; `null` before its first message. */
  const goesOnRef = useRef<string | null>(null);
  /** The conversation the next start shows; `undefined` leaves it to the panel's own wish. */
  const nextRef = useRef<string | null | undefined>(undefined);
  const modeRef = useRef<OpenMode>('default');
  const toldModeRef = useRef<string | null>(null);
  /** What was sent and has no line yet, in the order it went; a row for it may stand already. */
  const unheardRef = useRef<{ text: string; hasRow: boolean }[]>([]);
  /** The lines of what was sent from here, whose rows stand under other ids. */
  const ownLinesRef = useRef(new Set<string>());
  const questionsRef = useRef(new Map<string, AbortController>());
  const answeringRef = useRef(new Set<Promise<void>>());
  const detailsRef = useRef(new Map<string, Promise<void>>());
  /** The turn a turn that nobody here sent goes on after. */
  const ownSinceRef = useRef<string | null>(null);
  /** The undo of a turn nobody here sent is taken while Claude Code already works. */
  const startingPointRef = useRef<Promise<void> | null>(null);
  /** A command was allowed that goes on after its turn. */
  const mayRunOnRef = useRef(false);
  /** The last message that was not sent is with whoever wrote it again, and may stand in no terminal. */
  const areWordsBackRef = useRef(false);
  const openingRef = useRef<Promise<unknown> | null>(null);
  const stoppingRef = useRef<Promise<void> | null>(null);
  const reopenRef = useRef<(() => Promise<void>) | null>(null);
  const askRef = useRef<(view: TalkView, ask: OpenAsk, lostAnswers: number) => void>(NOTHING);
  const clientRef = useRef<TurnClient | null>(null);
  const takeRef = useRef<(view: TalkView, change: TalkChange | null) => void>(NOTHING);
  const link = useCallback((): TalkLink => (linkRef.current ??= createTalkLink(wire, { onHeard: (view, change) => takeRef.current(view, change) })), [wire]);

  const setStatusTracked = useCallback((next: AcpSessionStatus) => {
    drawText();
    statusRef.current = next;
    setStatus(next);
    setSessionId(sessionIdRef.current);
  }, [drawText]);
  const push = useCallback((event: AcpEvent) => updateEvents((previous) => [...previous, event]), [updateEvents]);
  const setChoices = useCallback((next: AcpSessionChoices) => {
    choicesRef.current = next;
    setChoicesState(next);
  }, []);
  const setApprovedOntologyWriteTracked = useCallback((request: AcpPermissionRequest | null) => {
    approvedOntologyWriteRef.current = request;
    setApprovedOntologyWrite(request);
  }, []);
  const emitWorkReceipt = useCallback((receipt: AcpWorkReceipt) => {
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
  const failTurn = useCallback((message: string) => {
    updateEvents((previous) => [...withoutErrorEcho(previous, message)]);
    setError(message);
  }, [updateEvents]);

  const keepPast = useCallback(() => {
    const [id, opened] = [sessionIdRef.current, goesOnRef.current];
    if (id === null || opened === null || vaultRoot === null) return;
    pastTalks.keep({ id, opened, lastTurn: link().lastTurn(), folder: vaultRoot, runtimeId, events: eventsRef.current, updatedAt: new Date().toISOString(), standsApart: latest.current.standsApart });
    setSessions(pastTalks.listed(vaultRoot, runtimeId));
  }, [eventsRef, latest, link, runtimeId, vaultRoot]);

  const finishTurn = useCallback((outcome: AcpTurnCompletion['outcome'], stopReason: string | null) => {
    const active = activeTurnRef.current;
    if (!active) return;
    activeTurnRef.current = null;
    lastTurnRef.current = { start: active.start, investigation: active.investigation, readOnly: active.readOnly };
    const isCutShort = active.cancelRequested || stopReason === 'session_closed';
    // One stopped in the terminal: nothing here told the person so.
    const isStoppedThere = !isCutShort && stopReason === 'cancelled';
    const endedEarly = stopReason === 'not_sent' ? null : isCutShort || isStoppedThere ? 'stopped' : outcome === 'failed' ? 'failed' : null;
    if (endedEarly) noteEndedEarly(active.start.sessionId, eventsRef.current, active.start.userEventId, endedEarly);
    if (isStoppedThere) markEndedEarly(active.start.sessionId);
    if (outcome === 'completed') setRetriedError(null);
    if (!isCutShort) forgetEndedCalls(allowedCallsRef.current);
    finishTurnUndo(active.start.sessionId, active.undoTurnId, (line) => reportWebviewError('unhandledrejection', new Error(line)));
    // A card of the turn that just ended must not stay answerable: its write would be allowed after the turn is over.
    refuseOpenAsk({ permissionDecisionTimerRef, pendingResolverRef, setPending });
    setActiveTurnReadOnly(false);
    setActiveTurnOutlivesScreen(false);
    setTurnStopping(false);
    setTurnMessage(null);
    turnStopTimerRef.current?.();
    turnStopTimerRef.current = null;
    keepPast();
    if (!active.observer) return;
    const completion: AcpTurnCompletion = {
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
  }, [eventsRef, keepPast, markEndedEarly, updateEvents]);

  /** Ends the terminal once every open question was refused, and leaves the rows; the next message goes on. */
  const endTerminal = useCallback(async () => {
    refuseOpenAsk({ permissionDecisionTimerRef, pendingResolverRef, setPending });
    // Refused before its terminal ends, so that nothing takes the end of it for an answer.
    await Promise.allSettled(answeringRef.current);
    const ending = link().end().catch((failure: unknown) => reportWebviewError('unhandledrejection', failure));
    setTerminal(null);
    setTalkView(null);
    toldModeRef.current = null;
    unheardRef.current = [];
    mayRunOnRef.current = false;
    questionsRef.current.clear();
    detailsRef.current.clear();
    await ending;
  }, [link]);

  const restingMode = useCallback(() => {
    if (readAskBeforeEveryWrite() && !isInAskingMode(choicesRef.current)) modeRef.current = 'default';
    setChoices(choicesOf(modeRef.current, choicesRef.current.currentModelId));
  }, [setChoices]);

  /**
   * Ask before every write is a promise about Claude Code's own mode too, for Atlas judges only what it is
   * asked. At rest it goes on in a terminal that asks; a turn that runs is stopped.
   */
  const holdAskingMode = useCallback((): true | Promise<boolean> => {
    if (!readAskBeforeEveryWrite() || isInAskingMode(choicesRef.current)) return true;
    const from = choicesRef.current.currentModeId ?? '';
    return endTerminal().then(() => {
      restingMode();
      push({ kind: 'notice', id: nextEventId(), text: 'mode-set-back', from, mode: 'default' });
      return true;
    });
  }, [endTerminal, push, restingMode]);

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
    if (model !== null && model !== choicesRef.current.currentModelId) setChoices({ ...choicesRef.current, currentModelId: model });
    if (mode === null || mode === toldModeRef.current) return;
    const from = toldModeRef.current ?? modeRef.current;
    toldModeRef.current = mode;
    if (isOpenMode(mode)) modeRef.current = mode;
    setChoices({ ...choicesRef.current, currentModeId: mode });
    if (modeKeepsGate(mode) || from === mode) return;
    const mustStop = readAskBeforeEveryWrite() && activeTurnRef.current !== null;
    push({ kind: 'notice', id: nextEventId(), text: mustStop ? 'mode-stopped' : 'mode-moved', mode, from, serverGate: false });
    if (mustStop) stopTurn();
  }, [push, setChoices, stopTurn]);

  const turnSession = useMemo<TurnSendSession>(() => ({
    runtimeId, vaultRoot, onTurnStarted, captureTaskBaseline, undoableTurns,
    clientRef, sessionIdRef, activeTurnRef, lastTurnRef, statusRef, generationRef, disposedRef, changingModeRef, openAsksRef, choicesRef,
    sessionConsentRef, gateOffRef, turnReadOnlyRef, turnOutlivesScreenRef, currentTurnScopeRef, latestUserRequestRef,
    setActiveTurnReadOnly, setActiveTurnOutlivesScreen, setReportedPlan, setLastTurnUpdateAt: noteTurnUpdate, failTurn, keepDiagnostic: NOTHING, push,
    takeBackRequest: (id) => updateEvents((previous) => previous.filter((event) => event.id !== id)),
    markEndedEarly, finishTurn, untilAtRest: () => Promise.resolve(), holdAskingMode, untilModeChosen: () => null,
    isAskingNow: () => !readAskBeforeEveryWrite() || isInAskingMode(choicesRef.current), modeFailure: () => `${MODE_FAILED}default`, onPrompted: NOTHING,
    setStatusTracked, setApprovedOntologyWriteTracked,
  }), [captureTaskBaseline, failTurn, finishTurn, holdAskingMode, markEndedEarly, noteTurnUpdate, onTurnStarted, push, runtimeId, setApprovedOntologyWriteTracked, setStatusTracked, undoableTurns, updateEvents, vaultRoot]);

  /** Reads what a step was given or gave back into its row, which waits for it before the turn ends. */
  const readDetail = useCallback((line: TalkLine, isOver: boolean, then: (row: AcpEvent | null) => void) => {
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
      if (row && (isOver || shown?.kind !== 'tool' || !TERMINAL_TOOL_STATES.has(shown.status))) updateEvents((previous) => withRow(previous, row));
      then(row);
    });
    detailsRef.current.set(line.id, reading);
    void reading.finally(() => {
      if (detailsRef.current.get(line.id) === reading) detailsRef.current.delete(line.id);
    });
  }, [eventsRef, link, updateEvents, vaultRoot, wire]);

  const settleRow = useCallback((row: AcpEvent) => {
    const session = sessionIdRef.current;
    if (row.kind !== 'tool' || session === null || !TERMINAL_TOOL_STATES.has(row.status)) return;
    const isCutOff = row.status === 'failed' && (activeTurnRef.current?.cancelRequested === true || allowedCallsRef.current.get(row.id)?.isCutOff === true);
    if (isCutOff) updateEvents((previous) => previous.map((event) => (event.id === row.id && event.kind === 'tool' ? { ...event, status: 'cancelled' } : event)));
    settleCall({ id: row.id, status: row.status, isCutOff, sessionId: session, isOfWriter: () => true }, {
      onToolSettledRef: {
        current: (id, state) => {
          settleTurnUndoTool(session, eventsRef.current, activeTurnRef.current?.start.userEventId, id);
          onToolSettledRef.current?.(id, state);
        },
      },
      approvedOntologyWriteRef, approvedReceiptsRef, allowedCallsRef, emitWorkReceipt, setApprovedOntologyWriteTracked,
    });
  }, [emitWorkReceipt, eventsRef, setApprovedOntologyWriteTracked, updateEvents]);

  /** A turn that this conversation did not send runs: one typed in the terminal or queued, or one Claude Code began by itself. */
  const beginUnsentTurn = useCallback((view: TalkView, said: { userEventId: string; text: string } | null) => {
    if (activeTurnRef.current || view.stands === 'ended') return;
    const last = view.turns.at(-1);
    if (!last || last.ended !== null) return;
    ownSinceRef.current = view.turns.at(-2)?.id ?? null;
    setError(null);
    if (statusRef.current === 'idle' || statusRef.current === 'exited') setStatusTracked('ready');
    startingPointRef.current = beginOwnTurn(turnSession, said);
  }, [setStatusTracked, turnSession]);

  const takeLine = useCallback((view: TalkView, line: TalkLine, before: string | null) => {
    if (vaultRoot === null) return;
    if (line.body.kind === 'person') {
      setIsTypedOnly(false);
      if (ownLinesRef.current.has(line.id) || eventsRef.current.some(({ id }) => id === line.id)) return;
      const { text, written } = line.body;
      const sent = written === 'elsewhere' ? -1 : Math.max(unheardRef.current.findIndex((one) => one.text.trim() === text.trim()), unheardRef.current.length > 0 ? 0 : -1);
      const [own] = sent < 0 ? [] : unheardRef.current.splice(sent, 1);
      if (own?.hasRow) {
        ownLinesRef.current.add(line.id);
        return;
      }
    } else if (before === null) beginUnsentTurn(view, null);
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
    const drawn = row.kind === 'tool' && needsDetail && known !== undefined ? { ...row, rawInput: known, ...(isOver && shown?.kind === 'tool' ? { status: shown.status } : {}) } : row;
    if (row.kind === 'tool') noteTurnUndoTool(sessionIdRef.current, row);
    updateEvents((rows) => withRow(rows, drawn, before));
    if (row.kind === 'user') beginUnsentTurn(view, { userEventId: row.id, text: row.text });
    if (needsDetail) readDetail(line, isOver, (read) => { if (read) settleRow(read); });
    else settleRow(row);
  }, [beginUnsentTurn, eventsRef, joinText, noteTurnUpdate, readDetail, settleRow, updateEvents, vaultRoot]);

  /** Asks the screen's rules, then the person, and sends what they said. Anything else that happens refuses. */
  const answerAsk = useCallback(async (view: TalkView, ask: OpenAsk, lostAnswers: number) => {
    const session = sessionIdRef.current;
    const at = link().terminal();
    if (vaultRoot === null || session === null || at === null) return;
    beginUnsentTurn(view, null);
    const question = new AbortController();
    questionsRef.current.set(ask.id, question);
    const picks: { current: string[][] | null } = { current: null };
    let by: SaidToAnswer = 'setting';
    const read = requestOf(ask, { folder: vaultRoot, sessionId: session });
    // An answer that was lost once is given by nobody but the person.
    const request: AcpPermissionRequest = lostAnswers > 0 && !read.onlyPerson ? { ...read, onlyPerson: 'again' } : read;
    const { mcpServers: servers } = latest.current;
    const isOver = () => question.signal.aborted;
    const [generation, turn] = [generationRef.current, activeTurnRef.current];
    // Stop, another conversation or a turn that is over: nobody is left who could let it pass.
    const isCancelled = () => generationRef.current !== generation || activeTurnRef.current !== turn || turn?.cancelRequested === true;
    const decide = async (): Promise<string | null> => {
      await startingPointRef.current;
      if (isCancelled()) return null;
      const verdict = request.onlyPerson ? ASKS : await requestVerdict(request, { acpSessionId: null, vaultRoot, atlasServer: null, terminal: at }).catch(() => ASKS);
      if (isOver() || isCancelled()) return null;
      const [allowOnce] = request.options.filter(({ kind }) => kind === 'allow_once');
      if (allowOnce && verdict.kind === 'reads' && verdict.place === 'open-folder') {
        const noteAllowed = (note: AcpAutoDecision | undefined) => {
          if (typeof note === 'string') push({ kind: 'notice', id: nextEventId(), text: 'auto-allowed', detail: note });
        };
        const decision = autoDecideRef.current?.(request);
        if (decision !== undefined && isPromise(decision)) void decision.then(noteAllowed, NOTHING);
        else noteAllowed(decision);
        return allowOnce.optionId;
      }
      return askPermission(request, {
        runtimeId, vaultRoot, mcpServers: servers, acpSessionRef: { current: null }, terminal: at, approvalSettleMs, generationRef, statusRef, activeTurnRef, sessionIdRef, latestUserRequestRef, choicesRef,
        autoDecideRef: {
          current: (asked) => {
            const note = (decision: AcpAutoDecision) => {
              if (typeof decision === 'string' || (decision !== null && typeof decision === 'object' && 'reject' in decision)) by = 'screen-rule';
              return decision;
            };
            const decision = autoDecideRef.current?.(asked) ?? null;
            return isPromise(decision) ? decision.then(note) : note(decision);
          },
        },
        organizationJudge: NATIVE_ORGANIZATION_JUDGE, approvedReceiptsRef, pendingResolverRef, permissionDecisionTimerRef, openAsksRef, askChainRef,
        setPending: (next) => {
          const shown = typeof next === 'function' ? null : next;
          if (shown === null) return setPending(null);
          by = 'person';
          setPending({
            ...shown,
            ...(lostAnswers > 0 ? { lostAnswers } : {}),
            ...(request.onlyPerson === 'choice' ? {
              choose: (picked: string[][]) => {
                if (!answersAll(request.questions ?? [], picked)) return;
                picks.current = picked;
                shown.resolve(CHOSEN);
              },
            } : {}),
          });
        },
        writesWithoutCardNow: () => rememberChoices && !readAskBeforeEveryWrite(),
        asksEveryWriteNow: readAskBeforeEveryWrite,
        noteLastingAllow: NOTHING,
        noteAllowed: (allowed) => {
          if (allowed.rawInput.run_in_background === true) mayRunOnRef.current = true;
          noteAllowedCall(allowedCallsRef.current, allowed, vaultRoot);
        },
        beforeWrite: async (toolCallId, toolKind) => {
          const turn = activeTurnRef.current?.start;
          if (turn) await beforeTurnWrite(turn.sessionId, toolCallId, toolKind);
        },
        emitWorkReceipt, push, setApprovedOntologyWriteTracked,
        noteWithdrawn: (asked) => {
          if (!isCancelled()) push({ kind: 'notice', id: nextEventId(), text: 'question-left', ...askedTarget(asked, vaultRoot) });
        },
      }, question.signal);
    };
    const chosen = await decide().catch(() => REFUSE);
    if (isOver()) return;
    // A stop that came after the last look still takes the allow back.
    const answer = answerOf(isCancelled() || link().terminal() !== at ? null : chosen, picks.current);
    questionsRef.current.delete(ask.id);
    const became = await wire.answer(ask.id, answer, by);
    // Whether an answer that may have arrived did is only known by what follows, and the terminal shows it.
    if (became === 'failed' && link().terminal() === at && link().view()?.asks.some(({ id }) => id === ask.id)) askRef.current(link().view()!, ask, lostAnswers + 1);
  }, [approvalSettleMs, beginUnsentTurn, emitWorkReceipt, latest, link, push, rememberChoices, runtimeId, setApprovedOntologyWriteTracked, vaultRoot, wire]);
  const take = useCallback((view: TalkView, change: TalkChange | null) => {
    noteMode(view);
    if (view.hasUnheardPast && !eventsRef.current.some(({ id }) => id === UNHEARD_PAST.id)) updateEvents((rows) => [UNHEARD_PAST, ...rows]);
    const askCame = (ask: OpenAsk) => {
      if (ask.answerable === 'here' && !questionsRef.current.has(ask.id)) askRef.current(view, ask, 0);
    };
    const lineOf = (id: string) => view.lines.findLast((line) => line.id === id);
    switch (change?.kind) {
      case undefined: {
        for (const line of view.lines) takeLine(view, line, null);
        for (const [id, question] of questionsRef.current) if (!view.asks.some((ask) => ask.id === id)) { questionsRef.current.delete(id); question.abort(); }
        view.asks.forEach(askCame);
        break;
      }
      case 'added': takeLine(view, change.line, change.before); break;
      case 'became': takeLine(view, change.line, null); break;
      case 'grew':
      case 'step-became': {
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
    if (change?.kind === 'heard' || change?.kind === 'sending-became') noteTurnUpdate(statusRef.current === 'thinking' ? Date.now() : null);
    const active = activeTurnRef.current;
    const became = turnSince(view, ownSinceRef.current);
    if (active?.own && became.kind !== 'goes-on') {
      void Promise.allSettled(detailsRef.current.values()).then(() => {
        if (activeTurnRef.current !== active) return;
        if (became.kind === 'over' && became.stopReason === 'end_turn') endOwnTurn(turnSession);
        else {
          const error = became.kind === 'over' ? null : became.error;
          finishTurn(error === null ? 'cancelled' : 'failed', became.kind === 'over' ? became.stopReason : null);
          noteTurnUpdate(null);
          if (error !== null) failTurn(error);
          setStatusTracked(error === null ? 'ready' : 'error');
        }
      });
    }
    // At rest it ended by itself: the rows stay, and the next message goes on.
    if (view.stands === 'ended' && activeTurnRef.current === null) void endTerminal().then(restingMode);
    if (change?.kind !== 'grew') setTalkView((previous) => (previous && previous.hears === view.hears && previous.stands === view.stands && previous.sending === view.sending && previous.stopping === view.stopping && previous.asks === view.asks ? previous : view));
    listenersRef.current.forEach((listener) => listener());
  }, [endTerminal, eventsRef, failTurn, finishTurn, noteMode, noteTurnUpdate, restingMode, setStatusTracked, takeLine, turnSession, updateEvents]);

  const open = useCallback(async (text: string): Promise<void> => {
    const { mcpServers: servers, readMoreServers: readMore, systemPromptAppendix: appendix, locale: language } = latest.current;
    const more = await readMore?.();
    const hasVaultMcp = hasVaultMcpServer(servers);
    const goesOn = goesOnRef.current;
    const id = crypto.randomUUID();
    const opened = await link().open({
      id, folder: vaultRoot!, conversation: goesOn === null ? { kind: 'new' } : { kind: 'goes-on', opened: goesOn }, message: text,
      instructions: sessionSystemPrompt(hasVaultMcp, language, appendix), servers: [...(servers ?? []), ...(more ?? [])],
      mode: TALK_MODE[modeRef.current], run: fixId === null ? { kind: 'asks' } : { kind: 'on-a-fix', fix: fixId },
    });
    // Nothing went out, so the words go back; one that cannot go on begins no other conversation unasked.
    if (opened.kind === 'refused') {
      areWordsBackRef.current = true;
      throw new NotSent(openFailure(opened.why));
    }
    if (opened.kind === 'unknown') throw new Error(openFailure('unknown'));
    goesOnRef.current = id;
    setTerminal(opened.terminal);
    setIsLongUnheard(false);
  }, [fixId, latest, link, vaultRoot]);

  const prompt = useCallback<TurnClient['prompt']>(async (_session, blocks) => {
    const text = blocks.map((block) => block.text).join('\n\n');
    const generation = generationRef.current;
    const turn = activeTurnRef.current;
    const said = eventsRef.current.find((event) => event.id === turn?.start.userEventId);
    const sent = { text, hasRow: true };
    unheardRef.current.push(sent);
    const since = link().lastTurn();
    const goneOnFrom = goesOnRef.current;
    if (link().terminal() === null) {
      const opening = open(text);
      openingRef.current = opening.catch(NOTHING);
      try {
        await opening;
      } finally {
        openingRef.current = null;
      }
    } else {
      const id = crypto.randomUUID();
      setTurnMessage(id);
      const says = said?.kind === 'user' && said.fromPerson ? said.text : null;
      const became = await wire.send({ terminal: link().terminal()!, id, text, says });
      if (became.kind === 'refused' || became.kind === 'not-entered') {
        unheardRef.current = unheardRef.current.filter((one) => one !== sent);
        setTurnMessage(null);
        areWordsBackRef.current = became.kind === 'refused';
        throw new NotSent();
      }
      if (became.kind === 'typed-only') setIsTypedOnly(true);
    }
    if (generationRef.current !== generation) return { stopReason: 'cancelled' };
    const became = await link().untilOver(since);
    // A step's end may still be on its way to its row, and whoever reads the turn reads the rows.
    await Promise.allSettled(detailsRef.current.values());
    if (generationRef.current !== generation) return { stopReason: 'cancelled' };
    if (link().isOver()) {
      await endTerminal();
      restingMode();
    }
    if (became.kind === 'not-begun') {
      goesOnRef.current = goneOnFrom;
      areWordsBackRef.current = true;
      throw new NotSent(became.error);
    }
    if (became.kind === 'failed') throw new Error(became.error);
    return { stopReason: became.stopReason };
  }, [endTerminal, eventsRef, link, open, restingMode, wire]);

  const start = useCallback(async () => {
    // A panel put back at once would else be set to rest by the end of the last one.
    await stoppingRef.current;
    if (vaultRoot === null || disposedRef.current || latest.current.folderHeld || statusRef.current !== 'idle') return;
    setError(null);
    if (sessionIdRef.current === null) {
      const { resumeFirst: first, resumeLatest: wantsLatest } = latest.current;
      const wish = nextRef.current !== undefined ? nextRef.current : (first !== null && pastTalks.listed(vaultRoot, runtimeId).some((past) => past.sessionId === first) ? first : null) ?? (wantsLatest ? pastTalks.latest(vaultRoot, runtimeId) : null);
      nextRef.current = undefined;
      const past = wish === null ? null : pastTalks.take(wish);
      const id = past?.id ?? crypto.randomUUID();
      if (!past) pastTalks.hold(id);
      sessionIdRef.current = id;
      goesOnRef.current = past?.opened ?? null;
      link().takesUp(past?.lastTurn ?? null);
      if (past) updateEvents(() => withEndedEarlyMarks(id, past.events));
      else if (first !== null && !wantsLatest) push({ kind: 'notice', id: nextEventId(), text: 'not-reopened' });
      setSessions(pastTalks.listed(vaultRoot, runtimeId));
    }
    setStatusTracked('ready');
  }, [latest, link, push, runtimeId, setStatusTracked, updateEvents, vaultRoot]);

  const leftRunning = useCallback(async (): Promise<boolean | null> => {
    if (link().terminal() === null) return false;
    return mayRunOnRef.current ? null : false;
  }, [link]);

  const stopNow = useCallback(async (asked: boolean, running: boolean | null | Promise<boolean | null>) => {
    cutOffAllowedCalls(allowedCallsRef.current, push);
    allowedCallsRef.current.clear();
    finishTurn('cancelled', 'session_closed');
    generationRef.current += 1;
    closeOpenReceipts();
    setApprovedOntologyWriteTracked(null);
    setReportedPlan(null);
    noteTurnUpdate(null);
    keepPast();
    const hadTerminal = link().terminal() !== null || openingRef.current !== null;
    const endedWork = await running;
    // One that was still opening is ended as soon as it is there.
    if (openingRef.current) await openingRef.current;
    await endTerminal();
    if (hadTerminal && endedWork !== false) latest.current.onWorkEnded?.(endedWork === true);
    setStatusTracked('idle');
  }, [closeOpenReceipts, endTerminal, finishTurn, keepPast, latest, link, noteTurnUpdate, push, setApprovedOntologyWriteTracked, setStatusTracked]);

  const stop = useCallback((asked = false, running: boolean | null | Promise<boolean | null> = asked ? false : leftRunning()): Promise<void> => {
    const stopping = stopNow(asked, running);
    stoppingRef.current = stopping.catch(NOTHING);
    return stopping;
  }, [leftRunning, stopNow]);

  const leaveFor = useCallback(async (next: string | null, asked?: boolean) => {
    setStatusTracked('starting');
    await stop(asked);
    if (sessionIdRef.current !== null) pastTalks.leave(sessionIdRef.current);
    updateEvents(() => []);
    sessionIdRef.current = null;
    goesOnRef.current = null;
    latestUserRequestRef.current = null;
    lastTurnRef.current = null;
    ownLinesRef.current.clear();
    setApprovedOntologyWriteTracked(null);
    setError(null);
    setRetriedError(null);
    nextRef.current = next;
    setSessionId(null);
  }, [setApprovedOntologyWriteTracked, setStatusTracked, stop, updateEvents]);
  const switchSession = useCallback(async (next: string | null, asked?: boolean) => {
    await leaveFor(next, asked);
    await start();
  }, [leaveFor, start]);
  const reopen = useCallback(async (asked?: boolean) => {
    setStatusTracked('starting');
    await stop(asked);
    await start();
  }, [setStatusTracked, start, stop]);
  const retry = useCallback(async () => {
    if (statusRef.current === 'starting') return;
    setRetriedError(error);
    await reopen();
  }, [error, reopen]);
  const restOn = useCallback((next: string): Promise<void> | null => {
    if (activeTurnRef.current || openAsksRef.current > 0 || sessionIdRef.current === next) return null;
    updateEvents(() => []);
    return leaveFor(next);
  }, [leaveFor, updateEvents]);

  const sendInternal = useCallback(async (text: string, guard?: InvestigationSendGuard, shown?: string, author?: RequestAuthor, takes?: () => boolean, giveBack?: (to?: 'box') => void): Promise<boolean> => {
    if (statusRef.current === 'starting' || statusRef.current === 'idle') return false;
    setError(null);
    areWordsBackRef.current = false;
    try {
      const isSent = await sendTurn(text, guard, turnSession, shown, author, takes);
      if (!isSent && areWordsBackRef.current) giveBack?.('box');
      return isSent;
    } finally {
      link().resume();
    }
  }, [link, turnSession]);
  const send = useCallback((text: string, shown?: string, author?: RequestAuthor, takes?: () => boolean, giveBack?: (to?: 'box') => void) => sendInternal(text, undefined, shown, author, takes, giveBack), [sendInternal]);
  const sendInvestigation = useCallback((text: string, guard: InvestigationSendGuard, shown?: string) => sendInternal(text, guard, shown), [sendInternal]);
  const queue = useCallback(async (text: string): Promise<boolean> => {
    const at = link().terminal();
    if (at === null) return false;
    const sent = { text, hasRow: false };
    unheardRef.current.push(sent);
    const became = await wire.send({ terminal: at, id: crypto.randomUUID(), text, says: text });
    if (became.kind === 'refused' || became.kind === 'not-entered') unheardRef.current = unheardRef.current.filter((one) => one !== sent);
    if (became.kind === 'typed-only') setIsTypedOnly(true);
    return became.kind !== 'refused';
  }, [link, wire]);

  /** Claude Code takes another mode from its start only, so at rest it ends, and goes on in that one at the next message. */
  const chooseMode = useCallback(async (mode: string) => {
    if (!isOpenMode(mode) || activeTurnRef.current || mode === choicesRef.current.currentModeId) return;
    changingModeRef.current += 1;
    try {
      modeRef.current = mode;
      await endTerminal();
      setChoices(choicesOf(mode, choicesRef.current.currentModelId));
    } finally {
      changingModeRef.current -= 1;
    }
  }, [endTerminal, setChoices]);

  const rest = useCallback(async () => {
    if (activeTurnRef.current || openAsksRef.current > 0) return;
    keepPast();
    await endTerminal();
    restingMode();
  }, [endTerminal, keepPast, restingMode]);
  const { stays, look } = useIdleStop({
    isIdle: putAway && terminal !== null && (status === 'ready' || status === 'error') && pending === null, leftAtRest, whatRuns: leftRunning, wasTold: useCallback(() => false, []), end: rest,
  });
  const staysFor = useMemo<StaysFor | null>(() => stays && { work: stays, commands: NO_COMMANDS, end: () => void stop(true), look }, [look, stays, stop]);

  useLayoutEffect(() => {
    takeRef.current = take;
    askRef.current = (view, ask, lostAnswers) => {
      const answering = answerAsk(view, ask, lostAnswers).finally(() => answeringRef.current.delete(answering));
      answeringRef.current.add(answering);
    };
    reopenRef.current = reopen;
    turnReadOnlyRef.current = turnReadOnly;
    turnOutlivesScreenRef.current = turnOutlivesScreen;
    autoDecideRef.current = autoDecide;
    onToolSettledRef.current = onToolSettled;
    clientRef.current = { prompt };
  }, [answerAsk, autoDecide, onToolSettled, prompt, reopen, take, turnOutlivesScreen, turnReadOnly]);
  useEffect(() => {
    if (!askBeforeEveryWrite || isInAskingMode(choicesRef.current)) return;
    if (activeTurnRef.current) stopTurn();
    else void holdAskingMode();
  }, [askBeforeEveryWrite, holdAskingMode, stopTurn]);

  const stopRef = useRef(NOTHING);
  useLayoutEffect(() => {
    stopRef.current = () => void stop();
  }, [stop]);
  useEffect(() => {
    disposedRef.current = false;
    return () => {
      disposedRef.current = true;
      stopRef.current();
      if (sessionIdRef.current !== null) pastTalks.leave(sessionIdRef.current);
    };
  }, []);

  const isUnheard = terminal !== null && (talkView === null || talkView.hears === 'not-yet');
  useTimeout(() => setIsLongUnheard(true), isUnheard ? { after: LONG_UNHEARD_MS } : null);
  const heard = useMemo<SessionTalk['heard']>(() => ({
    subscribe: (listener) => {
      listenersRef.current.add(listener);
      return () => void listenersRef.current.delete(listener);
    },
    read: () => ({ talk: linkRef.current?.view() ?? null }),
  }), []);
  const talk = useMemo<SessionTalk>(() => ({
    terminal,
    needs: terminal === null ? null : talkView === null ? (isLongUnheard ? 'first' : null) : needsTerminalOf(talkView, isLongUnheard) ?? (isTypedOnly && talkView.stands !== 'ended' ? 'typed' : null),
    view: talkView, turnMessage, heard, queue,
  }), [heard, isLongUnheard, isTypedOnly, queue, talkView, terminal, turnMessage]);
  const shownChoices = useMemo(() => (askBeforeEveryWrite ? askingChoices(choices) : choices), [askBeforeEveryWrite, choices]);

  return {
    status, resting: false, sessionId, isUp: terminal !== null, agentPid: null, staysFor, lastTurnUpdateAt, events, activeTurnReadOnly, activeTurnOutlivesScreen, turnStopping, error,
    failedAgain: error !== null && retriedError !== null && isSameTrouble(retriedError, error),
    slashCommands: [], diagnostics: [], download: null, pending, approvedOntologyWrite, sessions, sessionsUnreadable: false, choices: shownChoices, reportedPlan,
    writesWithoutCard: rememberChoices && !(askBeforeEveryWrite && isInAskingMode(choices)),
    chooseModel: async () => {}, chooseMode, start, send, sendInvestigation, cancel: stopTurn, stopTurn, stop, leftRunning,
    commandRuns: async () => false, commands: NO_COMMANDS, switchSession, reopen, retry, restOn, talk,
  };
}
