import type { Dispatch, RefObject, SetStateAction } from 'react';

import type { AcpPermissionRequest } from '../permissions/permission-request';
import type { AcpSessionChoices } from '../session-choices/acp-session-choices';
import { nextEventId, type AcpEvent, type AcpSessionStatus } from '../conversation/acp-events';
import { readAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';
import type { HandTurn, RequestAuthor } from '@/shared/contract/acp';
import { withRequestLine } from '@/shared/lib/agent-request/request-line';
import { investigationPermissionVerified, type InvestigationSendGuard } from '../investigation/guard';
import type { ReportedPlan } from '../investigation/reported-plan';
import { unavailableTaskBaseline, type TaskBaselineCaptureResult } from '../tauri-task-baseline';
import type { AcpTurnCompletion, AcpTurnStart, ActiveTurn, PastTurn } from './acp-turn';
import { startTurnUndo, turnTakesUndo } from './turn-undo';

/** What a turn needs of whatever runs the agent; `prompt` answers when the turn is over. */
export interface TurnClient {
  prompt: (sessionId: string, blocks: Array<{ type: 'text'; text: string }>, handTurn: HandTurn) => Promise<{ stopReason?: string }>;
}

/** The request did not reach the agent, and whoever wrote it has its words again. A message says why, in the panel. */
export class NotSent extends Error {
  readonly why: 'not_sent' | 'not_started';

  constructor(message = '', why: 'not_sent' | 'not_started' = 'not_sent') {
    super(message);
    this.why = why;
  }
}

export interface TurnSendSession {
  runtimeId: string;
  vaultRoot: string | null;
  onTurnStarted: ((turn: AcpTurnStart) => ((turn: AcpTurnCompletion) => void | Promise<void>) | null) | undefined;
  captureTaskBaseline: ((turn: AcpTurnStart) => Promise<TaskBaselineCaptureResult>) | undefined;
  /** Each turn starts with a snapshot its writes can be undone to. */
  undoableTurns: boolean;
  clientRef: RefObject<TurnClient | null>;
  sessionIdRef: RefObject<string | null>;
  activeTurnRef: RefObject<ActiveTurn | null>;
  /** The turn before, which one the agent begins by itself goes on from. */
  lastTurnRef: RefObject<PastTurn | null>;
  statusRef: RefObject<AcpSessionStatus>;
  generationRef: RefObject<number>;
  disposedRef: RefObject<boolean>;
  changingModeRef: RefObject<number>;
  openAsksRef: RefObject<number>;
  choicesRef: RefObject<AcpSessionChoices>;
  sessionConsentRef: RefObject<boolean>;
  gateOffRef: RefObject<boolean>;
  turnReadOnlyRef: RefObject<((turn: AcpTurnStart) => boolean) | undefined>;
  turnOutlivesScreenRef: RefObject<((turn: AcpTurnStart) => boolean) | undefined>;
  currentTurnScopeRef: RefObject<{ runtimeId: string; vaultRoot: string | null }>;
  latestUserRequestRef: RefObject<string | null>;
  setActiveTurnReadOnly: Dispatch<SetStateAction<boolean>>;
  setActiveTurnOutlivesScreen: Dispatch<SetStateAction<boolean>>;
  setReportedPlan: Dispatch<SetStateAction<ReportedPlan | null>>;
  setLastTurnUpdateAt: (at: number | null) => void;
  failTurn: (message: string) => void;
  keepDiagnostic: (line: string) => void;
  push: (event: AcpEvent) => void;
  /** Takes the row of a request that did not go out off the screen. */
  takeBackRequest?: (userEventId: string) => void;
  /** Puts the line under an earlier answer that ended early, before a new request takes its place as the last. */
  markEndedEarly: (sessionId: string) => void;
  finishTurn: (outcome: AcpTurnCompletion['outcome'], stopReason: string | null) => void;
  /** False when every write must ask and the agent did not take a mode that asks: then nothing is sent. */
  holdAskingMode: () => true | Promise<boolean>;
  /** While every write must ask: the end of a change of mode the person chose, null when none is on its way. */
  untilModeChosen: () => Promise<void> | null;
  /** False when every write must ask and the mode the agent last told may not. */
  isAskingNow: () => boolean;
  /** The error of a request that was not sent because `holdAskingMode` failed. */
  modeFailure: () => string;
  /** Whether each write of an investigation asks the person, where the agent's own mode does not say so. */
  investigationHolds?: () => boolean;
  /** The request is about to go to the agent. */
  onPrompted: () => void;
  /** Resolves once the agent says that it rests; at once where it says nothing of its work. */
  untilAtRest: () => Promise<void>;
  setStatusTracked: (next: AcpSessionStatus) => void;
  setApprovedOntologyWriteTracked: (request: AcpPermissionRequest | null) => void;
}

/** What the turn's writes are judged against and undone to, taken as it starts; null when it takes neither. */
function takeStartingPoint(start: AcpTurnStart, session: TurnSendSession): Promise<void> | null {
  const takesUndo = session.undoableTurns && turnTakesUndo(start);
  return session.captureTaskBaseline || takesUndo ? startingPoint(start, takesUndo, session) : null;
}

async function startingPoint(start: AcpTurnStart, takesUndo: boolean, session: TurnSendSession): Promise<void> {
  const { captureTaskBaseline, activeTurnRef, keepDiagnostic, push } = session;
  const current = () => (activeTurnRef.current?.start === start ? activeTurnRef.current : null);
  if (captureTaskBaseline) {
    try {
      const baseline = await captureTaskBaseline(start);
      const turn = current();
      if (turn) turn.taskBaseline = baseline;
    } catch (error) {
      keepDiagnostic(`task-baseline: ${error instanceof Error ? error.message : String(error)}`);
      const turn = current();
      if (turn) turn.taskBaseline = unavailableTaskBaseline(start.startedAt, start.vaultRoot ?? '', [], ['capture_failed']);
    }
  }
  if (takesUndo) {
    const { toldWhy, turnId } = await startTurnUndo(start, () => current() !== null, push);
    const turn = current();
    if (turn) {
      turn.undoTurnId = turnId;
      // The reason already stands in the transcript, so the first write that asks does not say it again.
      if (toldWhy) turn.undoNoticeShown = true;
    }
  }
}

/**
 * The agent went on by itself, with no prompt: a command it had left in the background ended. It is a
 * turn like any other, so everything that asks whether the agent works finds it, its writes are
 * judged by the terms of the request it goes on with, and Stop ends it. No screen asked for it, so
 * it needs none to go on. `said`: a person wrote what it goes on with, somewhere this conversation did
 * not send it from, so it is a turn of their own under the screen's rules. Answers once what it began from is read.
 */
export function beginOwnTurn(session: TurnSendSession, said: { userEventId: string; text: string } | null = null): Promise<void> | null {
  const { runtimeId, vaultRoot, sessionIdRef, activeTurnRef, lastTurnRef, statusRef, latestUserRequestRef, setActiveTurnReadOnly, setActiveTurnOutlivesScreen, setLastTurnUpdateAt, setStatusTracked } = session;
  const sessionId = sessionIdRef.current;
  const restsAs = statusRef.current;
  if (!sessionId || activeTurnRef.current || (restsAs !== 'ready' && restsAs !== 'error')) return null;
  const before = lastTurnRef.current?.start.sessionId === sessionId ? lastTurnRef.current : null;
  const start: AcpTurnStart = {
    runtimeId, sessionId, vaultRoot,
    userEventId: said?.userEventId ?? before?.start.userEventId ?? '',
    text: said?.text ?? before?.start.text ?? latestUserRequestRef.current ?? '',
    startedAt: new Date().toISOString(),
  };
  // The screen is told first: what it says of a turn may rest on that.
  const observer = said ? observerOf(start, session) : null;
  const readOnly = said ? session.turnReadOnlyRef.current?.(start) === true : before?.readOnly === true;
  const outlivesScreen = !said || session.turnOutlivesScreenRef.current?.(start) === true;
  if (said) {
    latestUserRequestRef.current = said.text.trim();
    session.markEndedEarly(sessionId);
  }
  activeTurnRef.current = { ...newTurn(start), own: restsAs, observer, isPrompted: true, investigation: !said && before?.investigation === true, readOnly, outlivesScreen };
  setActiveTurnReadOnly(readOnly);
  setActiveTurnOutlivesScreen(outlivesScreen);
  setLastTurnUpdateAt(Date.now());
  setStatusTracked('thinking');
  const startingPoint = takeStartingPoint(start, session);
  // The agent works already: one that left the asking mode while it rested is stopped.
  void session.holdAskingMode();
  return startingPoint;
}

/** The agent rests again after a turn it began by itself; any other turn ends where it was sent. */
export function endOwnTurn({ activeTurnRef, finishTurn, setApprovedOntologyWriteTracked, setLastTurnUpdateAt, setStatusTracked }: TurnSendSession): void {
  const restsAs = activeTurnRef.current?.own;
  if (!restsAs) return;
  finishTurn('completed', 'end_turn');
  setApprovedOntologyWriteTracked(null);
  setLastTurnUpdateAt(null);
  setStatusTracked(restsAs);
}

function observerOf(start: AcpTurnStart, { onTurnStarted, keepDiagnostic }: TurnSendSession): ActiveTurn['observer'] {
  try {
    return onTurnStarted?.(start) ?? null;
  } catch (error) {
    keepDiagnostic(`analysis-capture: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

function newTurn(start: AcpTurnStart): ActiveTurn {
  return {
    start, own: null, observer: null, cancelRequested: false, taskBaseline: null, investigation: false, readOnly: false, outlivesScreen: false,
    isPrompted: false, stopping: false, removedConcepts: [], removalsAllowed: false, undoNoticeShown: false, undoTurnId: null,
  };
}

/**
 * Opens a turn, captures its baseline and undo snapshot, and prompts the agent only if nothing
 * changed meanwhile:
 * the session, the screen's runtime and folder, and, for an investigation, its permission state.
 * False when the turn never reached the agent.
 */
export async function sendTurn(
  text: string,
  guard: InvestigationSendGuard | undefined,
  session: TurnSendSession,
  shown?: string,
  /** Only the person's own goes back to their box when it fails. */
  author: RequestAuthor = guard || shown ? 'app' : 'person',
  /** From here the transcript has the request, sent or not, and nobody else need keep its words. False where they went back to the person. */
  take?: () => boolean,
): Promise<boolean> {
  const {
    runtimeId,
    vaultRoot,
    clientRef,
    sessionIdRef,
    activeTurnRef,
    statusRef,
    generationRef,
    disposedRef,
    changingModeRef,
    openAsksRef,
    choicesRef,
    sessionConsentRef,
    gateOffRef,
    turnReadOnlyRef,
    turnOutlivesScreenRef,
    currentTurnScopeRef,
    latestUserRequestRef,
    setActiveTurnReadOnly,
    setActiveTurnOutlivesScreen,
    setReportedPlan,
    setLastTurnUpdateAt,
    failTurn,
    push,
    markEndedEarly,
    finishTurn,
    holdAskingMode,
    untilModeChosen,
    isAskingNow,
    modeFailure,
    onPrompted,
    untilAtRest,
    setStatusTracked,
    setApprovedOntologyWriteTracked,
  } = session;
  const client = clientRef.current;
  const sessionId = sessionIdRef.current;
  if (!client || !sessionId || !text.trim() || activeTurnRef.current) return false;
  const permissionCurrent = () => !guard || (
    guard.runtimeId === runtimeId && changingModeRef.current === 0 && openAsksRef.current === 0
    && (session.investigationHolds?.() ?? investigationPermissionVerified(runtimeId, choicesRef.current, sessionConsentRef.current, gateOffRef.current))
  );
  if (guard && (statusRef.current !== 'ready' || !permissionCurrent())) return false;
  if (take?.() === false) return false;
  const generation = generationRef.current;
  const userEventId = nextEventId();
  const start: AcpTurnStart = { runtimeId, sessionId, vaultRoot, userEventId, text, startedAt: new Date().toISOString() };
  const observer = observerOf(start, session);
  const readOnly = turnReadOnlyRef.current?.(start) === true;
  const outlivesScreen = turnOutlivesScreenRef.current?.(start) === true;
  activeTurnRef.current = { ...newTurn(start), observer, investigation: Boolean(guard), readOnly, outlivesScreen };
  setActiveTurnReadOnly(readOnly);
  setActiveTurnOutlivesScreen(outlivesScreen);
  setReportedPlan(null);
  latestUserRequestRef.current = text.trim();
  markEndedEarly(sessionId);
  push({
    kind: 'user',
    id: userEventId,
    text,
    ...(shown ? { shown } : {}),
    ...(author === 'person' ? { fromPerson: true } : {}),
  });
  setLastTurnUpdateAt(Date.now());
  setStatusTracked('thinking');
  // With nothing to take, the prompt leaves in the press itself.
  const taken = takeStartingPoint(start, session);
  if (taken) await taken;
  const chosen = untilModeChosen();
  if (chosen) await chosen;
  const held = holdAskingMode();
  const isAskingHeld = held === true || await held;
  const active = activeTurnRef.current;
  const capturedBaseline = active?.start === start ? active.taskBaseline : null;
  const baselineInvalidated = capturedBaseline?.status === 'unavailable'
    && capturedBaseline.reasons.some((reason) => reason === 'context_changed' || reason === 'membership_changed');
  let investigationCurrent = permissionCurrent();
  if (guard && investigationCurrent) {
    try { investigationCurrent = await guard.revalidate(); } catch { investigationCurrent = false; }
    investigationCurrent = investigationCurrent && permissionCurrent();
  }
  const currentTurnScope = currentTurnScopeRef.current;
  if (generationRef.current !== generation || disposedRef.current || sessionIdRef.current !== sessionId
    || clientRef.current !== client || activeTurnRef.current?.start !== start || active?.start !== start || active.cancelRequested || baselineInvalidated || !investigationCurrent
    || currentTurnScope.runtimeId !== start.runtimeId || currentTurnScope.vaultRoot !== start.vaultRoot) {
    if (activeTurnRef.current?.start === start) {
      finishTurn('cancelled', !investigationCurrent ? 'investigation_context_changed' : baselineInvalidated
        || currentTurnScope.runtimeId !== start.runtimeId || currentTurnScope.vaultRoot !== start.vaultRoot
        ? 'capture_context_changed' : 'capture_cancelled');
      setLastTurnUpdateAt(null);
      setStatusTracked('ready');
    }
    return false;
  }
  // The agent may have moved again since it was held.
  if (!isAskingHeld || !isAskingNow()) {
    finishTurn('failed', null);
    setLastTurnUpdateAt(null);
    failTurn(modeFailure());
    setStatusTracked('error');
    return true;
  }
  active.isPrompted = true;
  onPrompted();
  try {
    const result = await client.prompt(sessionId, [{ type: 'text', text: withRequestLine(text, shown) }], {
      limit: readOnly || guard ? 'reads-only' : readAskBeforeEveryWrite() ? 'asks-each-write' : 'follows',
      by: author,
    });
    // An answered prompt is not the end: where a command ended meanwhile, the agent goes straight on.
    await untilAtRest();
    if (generationRef.current !== generation || activeTurnRef.current?.start !== start) return true;
    const outcome = result.stopReason === 'cancelled' ? 'cancelled'
      : result.stopReason && result.stopReason !== 'end_turn' ? 'failed' : 'completed';
    finishTurn(outcome, result.stopReason ?? null);
    if (!disposedRef.current) {
      setApprovedOntologyWriteTracked(null);
      setLastTurnUpdateAt(null);
      setStatusTracked('ready');
    }
  } catch (error) {
    const isLeft = generationRef.current !== generation || statusRef.current === 'exited';
    if (isLeft && error instanceof NotSent) {
      session.takeBackRequest?.(userEventId);
      return false;
    }
    if (isLeft) return true;
    if (error instanceof NotSent) {
      finishTurn('cancelled', error.why);
      // Above an error, the row of a request whose words nobody else keeps is what names it.
      if (take || !error.message) session.takeBackRequest?.(userEventId);
      setLastTurnUpdateAt(null);
      if (error.message) failTurn(error.message);
      setStatusTracked(error.message ? 'error' : 'ready');
      return false;
    }
    finishTurn('failed', null);
    setApprovedOntologyWriteTracked(null);
    setLastTurnUpdateAt(null);
    failTurn(error instanceof Error ? error.message : String(error));
    setStatusTracked('error');
  }
  return true;
}
