import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocale } from 'use-intl';

import {
  acpFixAgentStart,
  listenToAcpSession,
  prepareAcpAdapter,
  sendAcpLine,
  startAcpSession,
  stopAcpSession,
} from '@/shared/lib/agent-chat/tauri-acp';
import { acpSessionPid } from '@/shared/lib/agent-chat/acp-session-pid';
import { agentLeftRunning } from '@/shared/lib/work-status/agent-left-running';

import { askingModeOf, isPermissionProfileMode, modeKeepsGate, narrowsRunningTurn, tellsModeChanges } from './session-choices/mode-safety';
import type { InvestigationSendGuard } from './investigation/guard';
import { rememberModel, rememberSeenMode } from './session-choices/remembered-choices';
import type { ReportedPlan } from './investigation/reported-plan';
import { readAdapterNotice } from './connection/adapter-notice';
import { openSession } from './connection/open-session';
import { AGENT_EXITED, ALLOWS_UNKNOWN, isDiagnosticStderr, isSameTrouble, MODE_FAILED, NEW_CHAT_MODE_FAILED } from './trouble/acp-trouble';
import { withoutErrorEcho } from './trouble/error-echo';
import { useIdleStop } from './idle-stop';
import { useAdapterDiagnostics } from './trouble/use-adapter-diagnostics';
import type { AcpSlashCommand } from './session-choices/slash-commands';
import { hasVaultMcpServer, VAULT_MCP_SERVER_NAME, vaultWriteConsentOn } from './runtime-wiring/vault-mcp-server';
import { orderSessionsByRecency } from './session-recency';
import { createAcpClient, type AcpClient, type AcpTransport } from './acp-client';
import type { AcpPermissionRequest } from './permissions/permission-request';
import { requestVerdict } from './permissions/request-verdict';
import { applyCurrentMode, askingChoices, isInAskingMode, modeAsks, type AcpSessionChoices } from './session-choices/acp-session-choices';
import type { AcpSessionSummary } from './session-summaries';
import { agentUsage } from '@/entities/agent-usage';
import { readAskBeforeEveryWrite, useAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';
import type { AcpWorkReceipt } from '@/shared/lib/meaning-transition/acp-work-receipt';
import { nativeOrganizationJudgeWrite } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { readTauriVaultText } from '@/shared/lib/vault-folder/native-vault/tauri-vault-files';
import type { TaskBaselineCaptureResult } from './tauri-task-baseline';
import { appendEvent, nextEventId, type AcpEvent, type AcpSessionStatus } from './conversation/acp-events';
import { withUnstatedChangeNotice } from './conversation/unstated-change';
import {
  askPermission,
  isPromise,
  type AcpAutoDecision,
  type PendingPermission,
} from './permissions/ask-permission';
import type { OrganizationWriteJudge } from './permissions/organization-write-judge';
import { goesByAKeptAllow } from './permissions/kept-allow';
import { refuseOpenAsk } from './permissions/refuse-open-ask';
import { applySessionUpdate } from './session-updates/apply-session-update';
import type { SessionReplay } from './session-updates/session-replay';
import { turnEventsSnapshot, type AcpTurnCompletion, type AcpTurnStart, type ActiveTurn, type PastTurn } from './turns/acp-turn';
import { noteEndedEarly, withEndedEarlyMarks } from './turns/ended-early';
import { beginOwnTurn, endOwnTurn, sendTurn, type RequestAuthor, type TurnSendSession } from './turns/send-turn';
import { commandsLeft, type ToldWork } from './turns/told-work';
import { mayStartACommand } from './tool-calls/may-start-a-command';
import { endedReceipt } from './work-receipts/work-receipt';
import { cutOffAllowedCalls, forgetEndedCalls, noteAllowedCall, type AllowedCalls } from './turns/allowed-calls';
import { beforeTurnWrite, finishTurnUndo, noteTurnUndoTool, settleTurnUndoTool } from './turns/turn-undo';
import { deadline, pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

export type { AcpEvent, AcpSessionStatus } from './conversation/acp-events';
export type { AcpAutoDecision, PendingPermission } from './permissions/ask-permission';
export type { AcpTurnCompletion, AcpTurnStart } from './turns/acp-turn';

export interface UseAcpSessionOptions {
  runtimeId: string;
  /** The agent's name as the conversation shows it; usage figures carry it to the rail. */
  runtimeLabel?: string;
  vaultRoot: string | null;
  mcpServers?: unknown[];
  /** Read as a session opens and added after `mcpServers`: for a caller that outlives the screens where the servers change. */
  readMoreServers?: () => Promise<unknown[]>;
  approvalSettleMs?: number;
  onWorkReceipt?: (receipt: AcpWorkReceipt) => void;
  onTurnStarted?: (turn: AcpTurnStart) => ((turn: AcpTurnCompletion) => void | Promise<void>) | null;
  captureTaskBaseline?: (turn: AcpTurnStart) => Promise<TaskBaselineCaptureResult>;
  /** Each turn starts with a snapshot, so the panel can list what the conversation changed and undo it. */
  undoableTurns?: boolean;
  /** A note allows without a card, `{ reject }` refuses, null asks. Ontology writes never come here. */
  autoDecide?: (request: AcpPermissionRequest) => AcpAutoDecision | Promise<AcpAutoDecision>;
  /** Asked once as a turn starts; a read-only turn stays so for its whole life and none of its writes is answered without a person. */
  turnReadOnly?: (turn: AcpTurnStart) => boolean;
  turnOutlivesScreen?: (turn: AcpTurnStart) => boolean;
  onToolSettled?: (toolCallId: string, status: string) => void;
  systemPromptAppendix?: string | null;
  resumeLatest?: boolean;
  /**
   * With `resumeLatest`: the conversation the first start opens instead of the latest. One the agent
   * no longer lists gives way to the latest; one it lists and cannot load, to a blank one.
   * Without it: this conversation or a blank one that says so, never another.
   */
  resumeFirst?: string | null;
  /** Its conversations are never the folder's latest for another panel. */
  standsApart?: boolean;
  /** No screen shows it, or its dock is closed: its agent ends after ten minutes at rest, never while a command it started runs. */
  putAway?: boolean;
  /** With `putAway`: it was at rest when its screen was left, so the agent need not wait the ten minutes. */
  leftAtRest?: boolean;
  /** The agent ended without the person being asked: a command it had started ended with it or, where that is not `known`, may have. */
  onWorkEnded?: (known: boolean) => void;
  /** An unattended caller leaves it off: none of its writes applies without a card, and it keeps the adapter's own model. */
  rememberChoices?: boolean;
  /**
   * Starts the conversation for one workarounds fix (decision ba95a928): `vaultRoot` is then that fix's
   * worktree, edits inside its folders apply without a card, and its commands run in the agent's own
   * sandbox when Atlas can start it that way (`acpFixAgentStart`); otherwise each asks.
   */
  fixId?: string | null;
  /** Another conversation holds the folder, which has one agent: until it lets go, nothing here starts one. */
  folderHeld?: boolean;
}

/**
 * `shown`: the one line the transcript shows for a request the app wrote in full; whether it went.
 * `take`: asked as the transcript takes the request, so whoever wrote it need not keep it; false where
 * its words went back to the person, and then nothing is sent.
 * `giveBack`: the agent turned out to rest, so whoever wrote the request keeps it for the next one. Only
 * the app can end an agent under a request; one that the page holds itself is looked at before `take`.
 */
type SendRequest = (text: string, shown?: string, author?: RequestAuthor, take?: () => boolean, giveBack?: () => void) => Promise<boolean>;

/**
 * Why the agent of a conversation left at rest stays: a command it started runs, or `perhaps` one
 * does where that cannot be told. `commands` are the ones known by name. `end` ends the agent for a
 * person who was told so; `look` asks again, and lets it go once nothing runs.
 */
export interface StaysFor {
  work: 'running' | 'perhaps';
  commands: readonly string[];
  end: () => void;
  look: () => void;
}

const NEW_AGENT = { mayHaveStartedACommand: false, wasTold: false, atWork: false, background: 0 };
const NO_COMMANDS: readonly string[] = [];

/** The crate's judge of organization documents, through the desktop bridge; without it every such write asks. */
const NATIVE_ORGANIZATION_JUDGE: OrganizationWriteJudge = {
  text: (vaultRoot, relativePath) => readTauriVaultText(vaultRoot, relativePath),
  judge: (vaultRoot, relativePath, text) => nativeOrganizationJudgeWrite(vaultRoot, relativePath, text),
};
const BYTES_PER_MB = 1024 * 1024;

export const TURN_STOP_GRACE_MS = 5_000;
/** How long streamed text waits to be drawn with what follows it, on screen and in a panel put away. */
export const TEXT_DRAW_MS = 50;
const AWAY_TEXT_DRAW_MS = 500;

const EMPTY_CHOICES: AcpSessionChoices = {
  models: [],
  currentModelId: null,
  modes: [],
  currentModeId: null,
  unverifiedModeIds: [],
  droppedModeCount: 0,
};

/** A hook that holds one conversation of an agent, whatever runs the agent. */
export type UseSession = (options: UseAcpSessionOptions) => ReturnType<typeof useAcpSession>;

/**
 * One ACP session's lifetime. The screen shows only what has happened: a tool row appears after the
 * agent called it. A permission request waits for the screen; if the panel or session ends it
 * answers with a rejection, since counting an unasked question as allowed is having no gate.
 */
export function useAcpSession({
  runtimeId,
  runtimeLabel,
  vaultRoot,
  mcpServers,
  readMoreServers,
  approvalSettleMs = 0,
  onWorkReceipt,
  onTurnStarted,
  captureTaskBaseline,
  undoableTurns = false,
  autoDecide,
  turnReadOnly,
  turnOutlivesScreen,
  onToolSettled,
  systemPromptAppendix = null,
  resumeLatest = false,
  resumeFirst = null,
  standsApart = false,
  putAway = false,
  leftAtRest = false,
  onWorkEnded,
  rememberChoices = false,
  fixId = null,
  folderHeld = false,
}: UseAcpSessionOptions) {
  const locale = useLocale();
  const currentTurnScopeRef = useRef({ runtimeId, vaultRoot });
  useLayoutEffect(() => {
    currentTurnScopeRef.current = { runtimeId, vaultRoot };
  }, [runtimeId, vaultRoot]);
  const [status, setStatus] = useState<AcpSessionStatus>('idle');
  // `prompt` has no timeout, so a turn that ends without a result would hold the composer shut;
  // this tells "still working" from "stopped answering" (`turn-liveness.ts`).
  const [lastTurnUpdateAt, setLastTurnUpdateAt] = useState<number | null>(null);
  // A ref too: `onExit` runs outside render and needs the status at that moment (died mid-answer or finished).
  const statusRef = useRef<AcpSessionStatus>('idle');
  // null means none. An interrupted first npx fetch leaves a half-built cache (healed in
  // `src-tauri/crates/agent-setup/src/launch/npx_cache.rs`); `mb` is null until the first notice, as the total is unknown.
  const [download, setDownload] = useState<{ mb: number | null } | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  /** The open session, as the screen shows it: the conversation its list of changes belongs to. */
  const [sessionId, setSessionId] = useState<string | null>(null);
  /** The agent program's pid while it runs, which Work status lists the conversation under. */
  const [agentPid, setAgentPid] = useState<number | null>(null);
  const [events, setEvents] = useState<AcpEvent[]>([]);
  const eventsRef = useRef<AcpEvent[]>([]);
  /** Text that joined a row and is not drawn yet: when it came, and the timer that draws it. */
  const undrawnTextRef = useRef<{ at: number; cancel: CancelDelay } | null>(null);
  const putAwayRef = useLatestRef(putAway);
  const readMoreServersRef = useLatestRef(readMoreServers);
  const folderHeldRef = useLatestRef(folderHeld);
  const drawText = useCallback(() => {
    const undrawn = undrawnTextRef.current;
    if (!undrawn) return;
    undrawn.cancel();
    undrawnTextRef.current = null;
    setEvents(eventsRef.current);
    setLastTurnUpdateAt(undrawn.at);
  }, []);
  useEffect(() => () => undrawnTextRef.current?.cancel(), []);
  // A panel the person comes back to shows what arrived, without the wait of a panel put away.
  useEffect(() => {
    if (!putAway) drawText();
  }, [putAway, drawText]);
  // Whatever else the turn says draws the text before it, so a screen never shows them out of order.
  const noteTurnUpdate = useCallback((at: number | null) => {
    drawText();
    setLastTurnUpdateAt(at);
  }, [drawText]);
  const setStatusTracked = useCallback((next: AcpSessionStatus) => {
    drawText();
    statusRef.current = next;
    setStatus(next);
    setSessionId(sessionIdRef.current);
    if (next !== 'starting') setDownload(null);
  }, [drawText]);
  const updateEvents = useCallback((update: (previous: AcpEvent[]) => AcpEvent[]) => {
    drawText();
    const next = update(eventsRef.current);
    eventsRef.current = next;
    setEvents(next);
  }, [drawText]);
  /**
   * A chunk of streamed text. One that starts a row is drawn at once; one that joins a row waits for
   * those that follow it, because each drawing goes over the whole conversation.
   */
  const pushText = useCallback((event: AcpEvent) => {
    const previous = eventsRef.current;
    const next = appendEvent(previous, event);
    if (next.length !== previous.length) {
      noteTurnUpdate(Date.now());
      updateEvents(() => next);
      return;
    }
    eventsRef.current = next;
    const cancel = undrawnTextRef.current?.cancel
      ?? pollAgain(drawText, putAwayRef.current ? AWAY_TEXT_DRAW_MS : TEXT_DRAW_MS);
    undrawnTextRef.current = { at: Date.now(), cancel };
  }, [drawText, noteTurnUpdate, putAwayRef, updateEvents]);
  const activeTurnRef = useRef<ActiveTurn | null>(null);
  const lastTurnRef = useRef<PastTurn | null>(null);
  const [activeTurnReadOnly, setActiveTurnReadOnly] = useState(false);
  const [activeTurnOutlivesScreen, setActiveTurnOutlivesScreen] = useState(false);
  const [turnStopping, setTurnStopping] = useState(false);
  const turnStopTimerRef = useRef<CancelDelay | null>(null);
  const turnReadOnlyRef = useRef<UseAcpSessionOptions['turnReadOnly']>(undefined);
  const turnOutlivesScreenRef = useRef<UseAcpSessionOptions['turnOutlivesScreen']>(undefined);
  const [error, setError] = useState<string | null>(null);
  /** What the person's last Try again was meant to end, until a turn completes. */
  const [retriedError, setRetriedError] = useState<string | null>(null);
  const [slashCommands, setSlashCommands] = useState<AcpSlashCommand[]>([]);
  const { diagnostics, gateOffRef, keepDiagnostic, resetDiagnostics } = useAdapterDiagnostics();
  const [pending, setPending] = useState<PendingPermission | null>(null);
  const [approvedOntologyWrite, setApprovedOntologyWrite] =
    useState<AcpPermissionRequest | null>(null);
  const [sessions, setSessions] = useState<AcpSessionSummary[]>([]);
  /** The agent lists past conversations but the list could not be read; `sessions` is then empty for a failure. */
  const [sessionsUnreadable, setSessionsUnreadable] = useState(false);
  // Per adapter: codex offers 33 models, claude none (`session/set_model` is "no such method"),
  // so the screen draws only what arrived.
  const [choices, setChoicesState] = useState<AcpSessionChoices>(EMPTY_CHOICES);
  const [reportedPlan,setReportedPlan] = useState<ReportedPlan|null>(null);
  const choicesRef = useRef(EMPTY_CHOICES);
  const sessionConsentRef = useRef(false);
  const changingModeRef = useRef(0);
  const setChoices = useCallback((value: AcpSessionChoices | ((current: AcpSessionChoices) => AcpSessionChoices)) => {
    const next = typeof value === 'function' ? value(choicesRef.current) : value;
    choicesRef.current = next;
    setChoicesState(next);
  }, []);

  const clientRef = useRef<AcpClient | null>(null);
  const resumeIdRef = useRef<string | null>(null);
  const shownSessionIdRef = useRef<string | null>(null);
  const replayRef = useRef<SessionReplay | null>(null);
  const openAsksRef = useRef(0);
  // Without this, `switchSession(null)` clearing `resumeIdRef` and a `start()` resuming the latest
  // conversation cancel each other: a new conversation has to mean new.
  const freshRequestedRef = useRef(false);
  const resumeLatestRef = useRef(resumeLatest);
  const resumeFirstRef = useRef(resumeFirst);
  const standsApartRef = useLatestRef(standsApart);
  useEffect(() => {
    resumeLatestRef.current = resumeLatest;
    resumeFirstRef.current = resumeFirst;
  }, [resumeLatest, resumeFirst]);
  /**
   * The process ended by itself with nothing under way: `session` is the conversation on screen. Only a
   * message starts it again, so an agent that keeps exiting is never started in a loop.
   */
  const [rest, setRest] = useState<{ session: string | null } | null>(null);
  const restingRef = useRef(false);
  const setResting = useCallback((next: { session: string | null } | null) => {
    restingRef.current = next !== null;
    setRest(next);
  }, []);
  // `clientRef` fills only after everything finishes, so it is late as a guard.
  const startingRef = useRef(false);
  // Incremented on every `stop()`. `start()` checks it after each await and, when stale, cleans up
  // what it created itself: otherwise closing mid-start leaves the adapter running behind a closed screen.
  const generationRef = useRef(0);
  // `start` and `stop` cannot depend on each other (a cycle); the ref calls the latest.
  const startRef = useRef<(() => Promise<void>) | null>(null);
  const autoDecideRef = useRef<UseAcpSessionOptions['autoDecide']>(undefined);
  const onToolSettledRef = useRef<UseAcpSessionOptions['onToolSettled']>(undefined);
  const systemPromptAppendixRef = useRef<string | null>(systemPromptAppendix);
  /**
   * Of the agent that runs: whether it may have started a command, whether what runs under it was ever
   * told, and what it says itself, where it does: that it works, and how many commands it still waits for.
   */
  const agentRef = useRef(NEW_AGENT);
  /** The commands the agent still waits for, where it names them. */
  const [commands, setCommands] = useState(NO_COMMANDS);
  /** Lets a turn end that waits for the agent to rest. */
  const atRestRef = useRef<(() => void) | null>(null);
  const agentRests = useCallback(() => {
    agentRef.current = { ...agentRef.current, atWork: false };
    atRestRef.current?.();
    atRestRef.current = null;
  }, []);
  const untilAtRest = useCallback(() => (agentRef.current.atWork
    ? new Promise<void>((resolve) => { atRestRef.current = resolve; })
    : Promise.resolve()), []);
  const toldWorkRef = useRef<((told: ToldWork) => void) | null>(null);
  const stopRef = useRef<((asked?: boolean) => Promise<void>) | null>(null);
  const holdAskingModeRef = useRef<(() => true | Promise<boolean>) | null>(null);
  const stopTurnRef = useRef<(() => void) | null>(null);
  const reopenRef = useRef<(() => Promise<void>) | null>(null);
  /** Moves on with each change to another conversation, agent or folder; what was asked of one goes to no other. */
  const conversationRef = useRef(0);
  useEffect(() => {
    conversationRef.current += 1;
  }, [runtimeId, vaultRoot]);
  const acpSessionRef = useRef<string | null>(null);
  const unlistenRef = useRef<(() => void) | null>(null);
  const disposedRef = useRef(false);
  const pendingResolverRef = useRef<((optionId: string | null) => void) | null>(null);
  // One resolver slot let a second card overwrite the first, leaving its JSON-RPC id unanswered.
  const askChainRef = useRef<Promise<unknown>>(Promise.resolve());
  const permissionDecisionTimerRef = useRef<CancelDelay | null>(null);
  // Alongside state so the `tool_call_update` callback reads the latest approval target.
  const approvedOntologyWriteRef = useRef<AcpPermissionRequest | null>(null);
  const approvedReceiptsRef = useRef(new Map<string, {
    toolCallId: string | null;
    receipt: AcpWorkReceipt;
  }>());
  const allowedCallsRef = useRef<AllowedCalls>(new Map());
  const latestUserRequestRef = useRef<string | null>(null);
  const onWorkReceiptRef = useRef(onWorkReceipt);
  const onWorkEndedRef = useRef(onWorkEnded);
  const askBeforeEveryWrite = useAskBeforeEveryWrite();
  /** The running program writes without a question by an allow it was given for good, which no mode takes back. */
  const [goesUnasked, setGoesUnasked] = useState(false);
  const goesUnaskedRef = useRef(false);
  const noteGoesUnasked = useCallback((next: boolean) => {
    goesUnaskedRef.current = next;
    setGoesUnasked(next);
  }, []);
  /** The end of a program that goes unasked: none starts before it is gone. */
  const endingRef = useRef<Promise<void> | null>(null);
  const endForKeptAllowRef = useRef<(() => Promise<boolean>) | null>(null);
  const writesWithoutCardNow = useCallback(
    () => rememberChoices && !readAskBeforeEveryWrite(),
    [rememberChoices],
  );

  useEffect(() => {
    onWorkReceiptRef.current = onWorkReceipt;
  }, [onWorkReceipt]);

  const emitWorkReceipt = useCallback((receipt: AcpWorkReceipt) => {
    try {
      onWorkReceiptRef.current?.(receipt);
    } catch {
      // A local audit write must never strand the ACP permission response.
    }
  }, []);

  const setApprovedOntologyWriteTracked = useCallback(
    (request: AcpPermissionRequest | null) => {
      approvedOntologyWriteRef.current = request;
      setApprovedOntologyWrite(request);
    },
    [],
  );

  const push = useCallback((event: AcpEvent) => {
    updateEvents((previous) => appendEvent(previous, event));
  }, [updateEvents]);

  /** Ends the record of each allowed write whose end the agent never told: it may have been written. */
  const closeOpenReceipts = useCallback(() => {
    for (const { receipt } of approvedReceiptsRef.current.values()) emitWorkReceipt(endedReceipt(receipt, 'cancelled'));
    approvedReceiptsRef.current.clear();
  }, [emitWorkReceipt]);

  const markEndedEarly = useCallback((sessionId: string) => {
    updateEvents((previous) => withEndedEarlyMarks(sessionId, previous));
  }, [updateEvents]);

  const finishTurn = useCallback((outcome: AcpTurnCompletion['outcome'], stopReason: string | null) => {
    const active = activeTurnRef.current;
    if (!active) return;
    activeTurnRef.current = null;
    lastTurnRef.current = { start: active.start, investigation: active.investigation, readOnly: active.readOnly };
    const cutShort = active.cancelRequested || stopReason === 'session_closed';
    const endedEarly = cutShort ? 'stopped' : outcome === 'failed' ? 'failed' : stopReason === 'cancelled' ? 'refused' : null;
    if (endedEarly) noteEndedEarly(active.start.sessionId, eventsRef.current, active.start.userEventId, endedEarly);
    // The panel tells of a stop the person pressed; of this one nothing else does.
    if (endedEarly === 'refused') markEndedEarly(active.start.sessionId);
    if (outcome === 'completed') setRetriedError(null);
    if (!cutShort) forgetEndedCalls(allowedCallsRef.current);
    finishTurnUndo(active.start.sessionId, active.undoTurnId, keepDiagnostic);
    // A card of the turn that just ended must not stay answerable: its write would be allowed after the turn is over.
    refuseOpenAsk({ permissionDecisionTimerRef, pendingResolverRef, setPending });
    setActiveTurnReadOnly(false);
    setActiveTurnOutlivesScreen(false);
    setTurnStopping(false);
    if (turnStopTimerRef.current !== null) {
      turnStopTimerRef.current?.();
      turnStopTimerRef.current = null;
    }
    if (!active.observer) return;
    const turnEvents = turnEventsSnapshot(eventsRef.current, active.start.userEventId);
    const completion: AcpTurnCompletion = {
      ...active.start,
      endedAt: new Date().toISOString(),
      outcome: active.cancelRequested ? 'cancelled' : outcome,
      stopReason,
      events: turnEvents,
    };
    if (completion.events.some((event) => event.kind === 'tool' && event.outputEvidence)) {
      updateEvents((previous) => previous.map((event) => {
        if (event.kind !== 'tool' || !event.outputEvidence) return event;
        const { outputEvidence: _handedOver, ...kept } = event;
        return kept;
      }));
    }
    // Archival failure must not retry the prompt or turn a successful model
    // response into an ACP transport error. The caller owns save/retry UI.
    try {
      void Promise.resolve(active.observer(completion)).catch((error) => {
        keepDiagnostic(`analysis-archive: ${error instanceof Error ? error.message : String(error)}`);
      });
    } catch (error) {
      keepDiagnostic(`analysis-archive: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [keepDiagnostic, markEndedEarly, updateEvents]);

  // Stops the screen claiming a gate it no longer has; the checkpoint reassurance is attached only when `vaultWriteConsentOn`.
  const noteModeMoved = useCallback(
    (from: string | null, modeId: string, reason = `mode-clamped:${modeId}`) => {
      const isGateRemoving = !modeKeepsGate(modeId);
      const text = isPermissionProfileMode(modeId) ? 'profile-mode-moved'
        : isGateRemoving ? 'mode-moved'
        : modeAsks(choicesRef.current, modeId) ? 'mode-moved-asking' : 'mode-moved-unchecked';
      push({
        kind: 'notice',
        id: nextEventId(),
        text,
        mode: modeId,
        ...(from === null ? {} : { from }),
        serverGate: vaultWriteConsentOn(mcpServers),
      });
      if (isGateRemoving) keepDiagnostic(`gate-off:${reason}`);
    },
    [keepDiagnostic, mcpServers, push],
  );

  const settingBackRef = useRef<Promise<boolean> | null>(null);
  /** The agent was set back since the person's last request: it is not asked twice in one. */
  const isSetBackRef = useRef(false);
  /** The mode a person's own choice is being set to. */
  const chosenModeRef = useRef<string | null>(null);
  const choosingModeRef = useRef<Promise<void> | null>(null);
  /** The person's choice of a mode, from the press until the agent took it: until then the mode it is in proves nothing. */
  const untilModeChosen = useCallback(() => (readAskBeforeEveryWrite() ? choosingModeRef.current : null), []);
  /** Nothing has been said in the conversation yet. */
  const isNewChatRef = useRef(false);
  /** The agent did not take an asking mode since the last request that reached it. */
  const hasModeFailedRef = useRef(false);
  const modeFailure = useCallback(() => {
    const asking = askingModeOf(runtimeId);
    // One new chat that drifts says nothing of the next; a second failure, or an agent with no asking mode, does.
    const isLeftToSetting = isNewChatRef.current && (hasModeFailedRef.current || asking === null);
    hasModeFailedRef.current = true;
    return `${isLeftToSetting ? NEW_CHAT_MODE_FAILED : MODE_FAILED}${asking ?? ''}`;
  }, [runtimeId]);
  const onPrompted = useCallback(() => {
    isNewChatRef.current = false;
    hasModeFailedRef.current = false;
  }, []);
  const isAskingNow = useCallback(() => !readAskBeforeEveryWrite() || isInAskingMode(choicesRef.current), []);

  /** Says how a set-back ended, in place of the line that said it was under way, and stops a running turn it failed in. */
  const settleSetBack = useCallback((left: string, line: string | null, asking: string | null) => {
    const turn = activeTurnRef.current;
    const isRunning = turn?.isPrompted === true && !turn.cancelRequested;
    const isHeld = isAskingNow() && (!isRunning || narrowsRunningTurn(runtimeId));
    const isStopping = !isHeld && isRunning;
    const event: AcpEvent = {
      kind: 'notice',
      id: line ?? nextEventId(),
      text: isHeld ? 'mode-set-back' : isStopping ? 'mode-stopped' : 'mode-not-set-back',
      from: left,
      ...(isHeld && asking !== null ? { mode: asking } : {}),
    };
    updateEvents((previous) => (line === null
      ? [...previous, event]
      : previous.map((shown) => (shown.id === line ? event : shown))));
    if (!isHeld) keepDiagnostic(`gate-off:mode-not-set-back:${left}`);
    if (isStopping) stopTurnRef.current?.();
    return isHeld;
  }, [isAskingNow, keepDiagnostic, runtimeId, updateEvents]);

  /**
   * Ask before every write is a promise about the agent's own mode too: Atlas judges only what it is
   * asked. False when the agent is not known to be in a mode that asks; a turn it runs is then stopped.
   */
  const holdAskingMode = useCallback((): true | Promise<boolean> => {
    const client = clientRef.current;
    const sessionId = sessionIdRef.current;
    if (!client || !sessionId || isAskingNow()) return true;
    if (settingBackRef.current) return settingBackRef.current;
    const asking = askingModeOf(runtimeId);
    const left = choicesRef.current.currentModeId ?? '';
    // An agent that leaves again would otherwise be set back for ever.
    if (asking === null || isSetBackRef.current) return Promise.resolve(settleSetBack(left, null, asking));
    const line = nextEventId();
    push({ kind: 'notice', id: line, text: 'mode-setting-back', from: left, mode: asking });
    const setBack = async () => {
      const isTaken = await client.setMode(sessionId, asking);
      // Cleared here, not after the promise: a move told in between must not be passed over.
      settingBackRef.current = null;
      if (clientRef.current !== client || sessionIdRef.current !== sessionId) {
        // A conversation that rests has said why its agent was ended.
        updateEvents((previous) => (restingRef.current ? previous.filter((shown) => shown.id !== line) : previous.map((shown) => (
          shown.id === line ? { kind: 'notice', id: line, text: 'mode-not-set-back', from: left } : shown
        ))));
        return false;
      }
      isSetBackRef.current = true;
      const now = client.modeOf(sessionId);
      if (now !== null) setChoices((previous) => applyCurrentMode(previous, now));
      if (!readAskBeforeEveryWrite() && !isTaken) {
        // Switched off meanwhile, so nothing is broken; the agent's move is still to be said.
        updateEvents((previous) => previous.filter((shown) => shown.id !== line));
        noteModeMoved(null, now ?? left);
        return true;
      }
      return settleSetBack(left, line, asking);
    };
    settingBackRef.current = setBack();
    return settingBackRef.current;
  }, [isAskingNow, noteModeMoved, push, runtimeId, setChoices, settleSetBack, updateEvents]);

  // Through a ref: only the switch itself gives the agent another chance, not a render.
  useEffect(() => {
    if (!askBeforeEveryWrite || statusRef.current === 'starting') return;
    isSetBackRef.current = false;
    // At once, for what Rust reads takes a moment; a program known to go unasked ends all the same.
    if (!goesUnaskedRef.current) void holdAskingModeRef.current?.();
    void endForKeptAllowRef.current?.();
  }, [askBeforeEveryWrite]);

  const onModeMoved = useCallback((from: string | null, modeId: string) => {
    // While a conversation opens or Atlas sets it back, the answer to that decides (`modeOf`).
    if (statusRef.current === 'starting' || settingBackRef.current || modeId === chosenModeRef.current) return;
    if (isAskingNow()) noteModeMoved(from, modeId);
    // A turn being stopped is held again by the next request.
    else if (!activeTurnRef.current?.stopping) void holdAskingMode();
  }, [holdAskingMode, isAskingNow, noteModeMoved]);

  const applyUpdate = useCallback(
    (update: Record<string, unknown>, updateContext: { sessionId: string | null }) => applySessionUpdate(update, updateContext, {
      sessionIdRef,
      replayRef,
      activeTurnRef,
      onToolSettledRef: {
        current: (toolCallId: string, status: string) => {
          settleTurnUndoTool(updateContext.sessionId, eventsRef.current, activeTurnRef.current?.start.userEventId, toolCallId);
          onToolSettledRef.current?.(toolCallId, status);
        },
      },
      approvedOntologyWriteRef,
      approvedReceiptsRef,
      allowedCallsRef,
      setLastTurnUpdateAt: noteTurnUpdate,
      setReportedPlan,
      setSlashCommands,
      setChoices,
      choicesRef,
      onModeMoved,
      push: (event: AcpEvent) => {
        if (event.kind === 'tool') {
          noteTurnUndoTool(updateContext.sessionId, event);
          if (mayStartACommand(event)) agentRef.current = { ...agentRef.current, mayHaveStartedACommand: true };
        }
        push(event);
      },
      pushText,
      updateEvents,
      emitWorkReceipt,
      setApprovedOntologyWriteTracked,
      reportUsage: (usage) => agentUsage.record({ runtimeId, name: runtimeLabel ?? null }, usage),
    }),
    [emitWorkReceipt, noteTurnUpdate, onModeMoved, push, pushText, runtimeId, runtimeLabel, setApprovedOntologyWriteTracked, setChoices, updateEvents],
  );

  const askUser = useCallback((request: AcpPermissionRequest, withdrawn: AbortSignal) => askPermission(request, {
    runtimeId,
    vaultRoot,
    mcpServers,
    acpSessionRef,
    approvalSettleMs,
    generationRef,
    statusRef,
    activeTurnRef,
    sessionIdRef,
    latestUserRequestRef,
    choicesRef,
    autoDecideRef,
    organizationJudge: NATIVE_ORGANIZATION_JUDGE,
    approvedReceiptsRef,
    pendingResolverRef,
    permissionDecisionTimerRef,
    openAsksRef,
    askChainRef,
    setPending,
    writesWithoutCardNow,
    asksEveryWriteNow: readAskBeforeEveryWrite,
    noteLastingAllow: () => noteGoesUnasked(true),
    beforeWrite: async (toolCallId, toolKind) => {
      const turn = activeTurnRef.current?.start;
      if (turn) await beforeTurnWrite(turn.sessionId, toolCallId, toolKind);
    },
    noteAllowed: (allowed) => noteAllowedCall(allowedCallsRef.current, allowed, vaultRoot),
    emitWorkReceipt,
    push,
    setApprovedOntologyWriteTracked,
  }, withdrawn), [approvalSettleMs, writesWithoutCardNow, emitWorkReceipt, mcpServers, noteGoesUnasked, push, runtimeId, setApprovedOntologyWriteTracked, vaultRoot]);

  const start = useCallback(async () => {
    // A switch can end after its panel is gone, and nothing would stop an agent started then.
    if (!vaultRoot || disposedRef.current || folderHeldRef.current) return;
    // Take the lock before the first await: `clientRef` fills only after spawn, so a second `start()`
    // (dev double invocation, a new `mcpServers` array each render) would start two adapters.
    if (clientRef.current || startingRef.current || restingRef.current) return;
    startingRef.current = true;
    const generation = generationRef.current;
    const stale = () => generationRef.current !== generation;
    setStatusTracked('starting');
    setError(null);
    try {
      if (endingRef.current) {
        await endingRef.current;
        // It could not be ended, which the screen says.
        if (stale() || acpSessionRef.current !== null) return;
        setStatusTracked('starting');
      }
      // The adapter download belongs to Rust: closing the panel here leaves it running, and the
      // next start joins it instead of beginning again.
      await prepareAcpAdapter(runtimeId, (bytes) => {
        if (!stale()) setDownload({ mb: bytes === null ? null : Math.floor(bytes / BYTES_PER_MB) });
      });
      if (stale()) return;
      setDownload(null);
      const asksEveryWrite = readAskBeforeEveryWrite();
      const acpSessionId = await startAcpSession(runtimeId, vaultRoot, { fixId, vaultServerAsks: vaultWriteConsentOn(mcpServers), asksEveryWrite });
      if (!acpSessionId) throw new Error('bridge-unavailable');
      if (stale()) {
        await stopAcpSession(acpSessionId);
        return;
      }
      acpSessionRef.current = acpSessionId;
      noteGoesUnasked(false);
      setAgentPid(acpSessionPid(acpSessionId));
      agentRef.current = NEW_AGENT;
      setCommands(NO_COMMANDS);

      let onLine: ((line: string) => void) | null = null;
      const transport: AcpTransport = {
        send: (line) => sendAcpLine(acpSessionId, line),
        subscribe: (callback) => {
          onLine = callback;
          return () => {
            onLine = null;
          };
        },
      };

      resetDiagnostics();
      unlistenRef.current = await listenToAcpSession(acpSessionId, {
        onMessage: (line) => onLine?.(line),
        // stderr is diagnosis, not a bubble: the adapter's install log in the conversation is unreadable.
        onNotice: (message) => {
          const notice = readAdapterNotice(message);
          if (notice.kind === 'download-progress') {
            setDownload({ mb: notice.megabytes });
            // A download in flight is not a hang: restart the handshake deadline; a real stall still times out.
            if (!stale() && acpSessionRef.current === acpSessionId) {
              clientRef.current?.extendPendingDeadlines();
            }
            return;
          }
          if (notice.kind === 'download-done') {
            setDownload(null);
            return;
          }
          if (notice.kind === 'first-run-download') {
            setDownload({ mb: null });
            keepDiagnostic(message);
            return;
          }
          // `gate-off` means "we ask first outside the folder" is not kept: it must show, not fold away.
          if (notice.kind === 'gate-off') {
            push({ kind: 'notice', id: nextEventId(), text: 'gate-off' });
          }
          keepDiagnostic(message);
        },
        // Noise is never collected (`isDiagnosticStderr`); collected lines show only on error.
        onStderr: (line) => {
          if (!isDiagnosticStderr(line)) return;
          keepDiagnostic(line);
        },
        onExit: () => {
          // A late callback from an old session must not clear the current ref.
          if (stale() || acpSessionRef.current !== acpSessionId) return;
          noteGoesUnasked(false);
          if (statusRef.current === 'ready' && openAsksRef.current === 0) {
            const session = sessionIdRef.current;
            generationRef.current += 1;
            clientRef.current?.dispose();
            clientRef.current = null;
            unlistenRef.current?.();
            unlistenRef.current = null;
            acpSessionRef.current = null;
            sessionIdRef.current = null;
            startingRef.current = false;
            resumeIdRef.current = eventsRef.current.some((event) => event.kind !== 'notice') ? session : null;
            setAgentPid(null);
            setResting({ session });
            setStatusTracked('idle');
            void stopAcpSession(acpSessionId).catch((error: unknown) => reportWebviewError('unhandledrejection', error));
            return;
          }
          const midAnswer = statusRef.current === 'thinking' || openAsksRef.current > 0;
          const stopAsked = activeTurnRef.current?.cancelRequested === true;
          if (midAnswer && !stopAsked) setError(AGENT_EXITED);
          cutOffAllowedCalls(allowedCallsRef.current, push);
          allowedCallsRef.current.clear();
          finishTurn('failed', 'process_exited');
          setAgentPid(null);
          // A dead agent has nothing left for its closing to end.
          agentRests();
          agentRef.current = NEW_AGENT;
          setStatusTracked('exited');
          refuseOpenAsk({ permissionDecisionTimerRef, pendingResolverRef, setPending });
          setApprovedOntologyWriteTracked(null);
          closeOpenReceipts();
          // Pending calls never finish otherwise, and `clientRef` would block `start()` from restarting.
          clientRef.current?.dispose();
          clientRef.current = null;
          if (midAnswer && stopAsked) void reopenRef.current?.();
        },
      });

      if (stale()) {
        unlistenRef.current?.();
        unlistenRef.current = null;
        acpSessionRef.current = null;
        setAgentPid(null);
        await stopAcpSession(acpSessionId);
        return;
      }

      // By name: external connectors share the array, so non-empty does not mean the vault server is wired.
      const hasVaultMcp = hasVaultMcpServer(mcpServers);
      const client = createAcpClient(transport, {
        onUpdate: (update, updateContext) => {
          // A long history is not a hang: each line of it restarts the deadline of the load it answers.
          if (replayRef.current?.loading) clientRef.current?.extendPendingDeadlines();
          applyUpdate(update, updateContext);
        },
        onAutoAllowed: (request) => {
          // Atlas reads are answered inside the protocol client and skip `askUser`'s standing-round
          // receipt, so the active surface classifies them here.
          const noteAllowed = (note: AcpAutoDecision | undefined) => {
            if (typeof note === 'string') push({ kind: 'notice', id: nextEventId(), text: 'auto-allowed', detail: note });
          };
          const decision = autoDecideRef.current?.(request);
          if (decision !== undefined && isPromise(decision)) void decision.then(noteAllowed, () => undefined);
          else noteAllowed(decision);
        },
        cancelRequested: () => activeTurnRef.current?.cancelRequested === true,
        tellsModeChanges: tellsModeChanges(runtimeId),
        // Pass the name only when wired, or someone else's `atlas-vault` server would inherit the auto-allow.
        vaultMcpServerName: hasVaultMcp ? VAULT_MCP_SERVER_NAME : undefined,
        verdict: (request) => requestVerdict(request, { acpSessionId, vaultRoot, atlasServer: hasVaultMcp ? VAULT_MCP_SERVER_NAME : null }),
        askUser,
        onUnstatedChangeRefused: () => updateEvents(withUnstatedChangeNotice),
        onProtocolNotice: (message) => keepDiagnostic(message),
        onToldWork: (told, toldOf) => {
          if (!stale() && toldOf === sessionIdRef.current) toldWorkRef.current?.(told);
        },
      });
      clientRef.current = client;

      await client.initialize();
      const fixStart = fixId ? await acpFixAgentStart(acpSessionId) : null;
      const moreServers = await readMoreServersRef.current?.();
      if (stale()) return;
      const opened = await openSession({
        client,
        runtimeId,
        vaultRoot,
        mcpServers: moreServers ? [...(mcpServers ?? []), ...moreServers] : mcpServers,
        hasVaultMcp,
        locale,
        rememberChoices,
        asksEveryWrite: readAskBeforeEveryWrite,
        isStale: stale,
        resumeIdRef,
        resumeLatestRef,
        resumeFirstRef,
        standsApartRef,
        freshRequestedRef,
        disposedRef,
        systemPromptAppendixRef,
        sessionIdRef,
        shownSessionIdRef,
        replayRef,
        sessionConsentRef,
        latestUserRequestRef,
        setSessions,
        updateEvents,
        keepDiagnostic,
        fixStart,
      });
      if (!opened) return;

      if (!disposedRef.current) {
        setChoices(opened.choices);
        if (opened.gateRemovedMode !== null) {
          noteModeMoved(opened.leftMode, opened.gateRemovedMode, `mode-initial:${opened.gateRemovedMode}`);
        }
        // Fail closed and say so: without its own sandbox, in a mode that keeps the gate, the agent
        // asks for each command.
        if (fixId && !opened.fixSandboxed && opened.gateRemovedMode === null) {
          push({ kind: 'notice', id: nextEventId(), text: 'fix-commands-ask' });
        }
        isNewChatRef.current = !opened.isLoaded;
        isSetBackRef.current = false;
        setStatusTracked('ready');
        const openedMode = opened.choices.currentModeId;
        if (opened.leftMode !== null && openedMode !== null && opened.gateRemovedMode === null) {
          if (readAskBeforeEveryWrite() && !modeAsks(opened.choices, opened.leftMode)) {
            push({ kind: 'notice', id: nextEventId(), text: 'mode-set-back', from: opened.leftMode, mode: openedMode });
          } else noteModeMoved(opened.leftMode, openedMode);
        }
        // What was told, or switched on, between the last look at the mode and here.
        const now = sessionIdRef.current === null ? null : client.modeOf(sessionIdRef.current);
        if (now !== null && now !== openedMode) {
          setChoices((previous) => applyCurrentMode(previous, now));
          onModeMoved(openedMode, now);
        } else void holdAskingMode();
        // The setting may have gone on since the program was told.
        if (!asksEveryWrite) void endForKeptAllowRef.current?.();
      }
      // The list is filled after the session stands, so it does not hold up the frame the screen appears in.
      void client.listSessions(vaultRoot).then(
        (list) => {
          if (disposedRef.current || stale()) return;
          // Newest first, the order the resume chose from: the top history row and the reopened conversation must match.
          setSessions(orderSessionsByRecency(list));
          setSessionsUnreadable(false);
        },
        (failure: unknown) => {
          if (stale()) return;
          // This conversation still stands; the history says the list could not be read instead of looking empty.
          reportWebviewError('unhandledrejection', failure);
          if (!disposedRef.current) setSessionsUnreadable(true);
        },
      );
    } catch (error) {
      // Generation-guarded like every success-path await: a superseded start can reject after `stop()`
      // and must not clean up the replacement's listener, client or process.
      if (!stale()) {
        const message = error instanceof Error ? error.message : String(error);
        if (message.startsWith(MODE_FAILED)) hasModeFailedRef.current = true;
        setError(message);
        setStatusTracked('error');
        // The child may already be up; the next `start()` would spawn another and orphan it.
        const orphan = acpSessionRef.current;
        if (orphan) {
          acpSessionRef.current = null;
          setAgentPid(null);
          unlistenRef.current?.();
          unlistenRef.current = null;
          clientRef.current?.dispose();
          clientRef.current = null;
          // It may already be dead; the cleanup goes on either way.
          await stopAcpSession(orphan).catch((error: unknown) => reportWebviewError('unhandledrejection', error));
        }
      }
    } finally {
      // A stale start's lock was already released by stop() — and possibly re-taken by the
      // replacement start, whose lock this line must not open mid-start.
      if (!stale()) startingRef.current = false;
    }
  }, [
    standsApartRef,
    agentRests,
    applyUpdate,
    askUser,
    closeOpenReceipts,
    finishTurn,
    fixId,
    folderHeldRef,
    holdAskingMode,
    keepDiagnostic,
    // A locale switch must reach a session started after it, not only the next remount.
    locale,
    mcpServers,
    noteGoesUnasked,
    noteModeMoved,
    onModeMoved,
    push,
    readMoreServersRef,
    resetDiagnostics,
    runtimeId,
    rememberChoices,
    setApprovedOntologyWriteTracked,
    setChoices,
    setResting,
    setStatusTracked,
    updateEvents,
    vaultRoot,
  ]);

  /** Ends the process, with `sessionId`, or a blank conversation, for the next start to open. */
  const leaveFor = useCallback(
    async (sessionId: string | null, asked?: boolean) => {
      conversationRef.current += 1;
      // At once: until the old agent has ended, a request pressed now must wait for the next one.
      setStatusTracked('starting');
      await stopRef.current?.(asked);
      updateEvents(() => []);
      shownSessionIdRef.current = null;
      latestUserRequestRef.current = null;
      setApprovedOntologyWriteTracked(null);
      setError(null);
      setRetriedError(null);
      resumeIdRef.current = sessionId;
      // A person asked for a blank conversation, so the automatic resume stops; picking a past one restores it.
      freshRequestedRef.current = sessionId === null;
      setChoices(EMPTY_CHOICES);
    },
    [setApprovedOntologyWriteTracked, setChoices, setStatusTracked, updateEvents],
  );

  /**
   * Ends the process and starts it again: swapping only the session splits "what is alive" across two places.
   * `asked`: the person was asked, and chose to end what runs.
   */
  const switchSession = useCallback(
    async (sessionId: string | null, asked?: boolean) => {
      await leaveFor(sessionId, asked);
      await startRef.current?.();
    },
    [leaveFor],
  );

  /**
   * Ends the process and starts it again on the conversation it holds, whose rows stay on screen.
   * One that never opened, or in which nothing was said, starts as the first start would have.
   * `asked`: the person chose to end what runs.
   */
  const reopen = useCallback(async (asked?: boolean) => {
    const said = eventsRef.current.some((event) => event.kind !== 'notice');
    resumeIdRef.current = (said ? sessionIdRef.current : null) ?? resumeIdRef.current;
    setStatusTracked('starting');
    await stopRef.current?.(asked);
    await startRef.current?.();
  }, [setStatusTracked]);

  /** The person's Try again after a failure. It sends nothing. */
  const retry = useCallback(async () => {
    if (statusRef.current === 'starting') return;
    setRetriedError(error);
    await reopen();
  }, [error, reopen]);

  /**
   * Has the next start open `sessionId`, for a panel at rest on another conversation. Null when it
   * already holds that one, or runs a turn or an open request, which this never ends.
   */
  const restOn = useCallback(
    (sessionId: string): Promise<void> | null => {
      if (activeTurnRef.current || openAsksRef.current > 0) return null;
      if ((sessionIdRef.current ?? resumeIdRef.current) === sessionId) return null;
      // At once: the process takes a moment to end, and the other conversation must not show meanwhile.
      updateEvents(() => []);
      return leaveFor(sessionId);
    },
    [leaveFor, updateEvents],
  );

  /** Does not change screen state first: if the adapter refuses (as claude does for models) the screen would pretend it changed. */
  const chooseModel = useCallback(async (modelId: string) => {
    const client = clientRef.current;
    const sessionId = sessionIdRef.current;
    if (!client || !sessionId) return;
    if (await client.setModel(sessionId, modelId)) {
      setChoices((previous) => ({ ...previous, currentModelId: modelId }));
      if (rememberChoices) rememberModel(vaultRoot, runtimeId, modelId);
    }
  }, [rememberChoices, runtimeId, setChoices, vaultRoot]);

  const chooseMode = useCallback(async (modeId: string) => {
    const client = clientRef.current;
    const sessionId = sessionIdRef.current;
    if (!client || !sessionId) return;
    const isHere = () => clientRef.current === client && sessionIdRef.current === sessionId;
    const mayChoose = () => modeKeepsGate(modeId) && (!readAskBeforeEveryWrite() || modeAsks(choicesRef.current, modeId));
    if (!mayChoose()) return;
    changingModeRef.current += 1;
    chosenModeRef.current = modeId;
    const choose = async () => {
      try {
        if (settingBackRef.current) await settingBackRef.current;
        // The setting may have gone on again meanwhile.
        if (!isHere() || !mayChoose()) return;
        const isTaken = await client.setMode(sessionId, modeId);
        if (!isHere()) return;
        const now = client.modeOf(sessionId);
        if (now !== null) setChoices((previous) => applyCurrentMode(previous, now));
        if (isTaken && now === modeId && rememberChoices) rememberSeenMode(sessionId, modeId);
      } finally {
        changingModeRef.current -= 1;
        if (chosenModeRef.current === modeId) chosenModeRef.current = null;
      }
    };
    const choosing = choose();
    choosingModeRef.current = choosing;
    try {
      await choosing;
    } finally {
      if (choosingModeRef.current === choosing) choosingModeRef.current = null;
    }
    // Asking may have been switched on while the agent changed.
    if (isHere()) void holdAskingMode();
  }, [holdAskingMode, rememberChoices, setChoices]);

  /** The agent often says the failure in its own words too; the error says it once, also after a retry clears it. */
  const failTurn = useCallback((message: string) => {
    updateEvents((previous) => [...withoutErrorEcho(previous, message)]);
    setError(message);
  }, [updateEvents]);

  const turnSession = useMemo<TurnSendSession>(() => ({
    runtimeId,
    vaultRoot,
    onTurnStarted,
    captureTaskBaseline,
    undoableTurns,
    clientRef,
    sessionIdRef,
    activeTurnRef,
    lastTurnRef,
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
    setLastTurnUpdateAt: noteTurnUpdate,
    failTurn,
    keepDiagnostic,
    push,
    markEndedEarly,
    finishTurn,
    untilAtRest,
    holdAskingMode,
    untilModeChosen,
    isAskingNow,
    modeFailure,
    onPrompted,
    setStatusTracked,
    setApprovedOntologyWriteTracked,
  }), [captureTaskBaseline, failTurn, finishTurn, gateOffRef, holdAskingMode, isAskingNow, keepDiagnostic, markEndedEarly, modeFailure, noteTurnUpdate, onPrompted, onTurnStarted, push, runtimeId, setApprovedOntologyWriteTracked, setStatusTracked, undoableTurns, untilAtRest, untilModeChosen, vaultRoot]);
  /**
   * Whether every write is to ask and the running program would not, or Rust did not say. A setting
   * switched on after an allow, and a file that another program wrote, both leave one so.
   */
  const isAllowKept = useCallback(async () => {
    const acpSessionId = acpSessionRef.current;
    if (acpSessionId === null || !readAskBeforeEveryWrite()) return false;
    if (!goesUnaskedRef.current) {
      const isKept = await goesByAKeptAllow(acpSessionId) ?? true;
      if (!isKept || acpSessionRef.current !== acpSessionId) return false;
      noteGoesUnasked(true);
    }
    return readAskBeforeEveryWrite();
  }, [noteGoesUnasked]);
  /**
   * Leaves the conversation with a program that asks about every write, begun anew where the running one
   * would not. False where there is none, which the screen says, or where the person left it meanwhile.
   */
  const holdAskingProgram = useCallback(async () => {
    const conversation = conversationRef.current;
    const isLeft = () => conversationRef.current !== conversation;
    const statusNow = () => statusRef.current;
    await endForKeptAllowRef.current?.();
    if (isLeft()) return false;
    if (!restingRef.current) return !(goesUnaskedRef.current && readAskBeforeEveryWrite());
    // The one that starts now is another request's.
    if (statusNow() === 'starting') return false;
    await reopenRef.current?.();
    if (isLeft() || statusNow() !== 'ready') return false;
    const isKept = await isAllowKept();
    if (isLeft()) return false;
    if (!isKept) return true;
    failTurn(ALLOWS_UNKNOWN);
    setStatusTracked('error');
    return false;
  }, [failTurn, isAllowKept, setStatusTracked]);
  const sendInternal = useCallback(
    async (text: string, guard?: InvestigationSendGuard, shown?: string, author?: RequestAuthor, take?: () => boolean): Promise<boolean> => {
      // The conversation may be open and its mode not yet settled.
      if (statusRef.current === 'starting') return false;
      isSetBackRef.current = false;
      if (readAskBeforeEveryWrite() && !activeTurnRef.current && !(await holdAskingProgram())) return false;
      return sendTurn(text, guard, turnSession, shown, author, take);
    },
    [holdAskingProgram, turnSession],
  );
  const hearOfWork = useCallback((told: ToldWork) => {
    if ('background' in told) {
      agentRef.current = { ...agentRef.current, background: told.background.length };
      setCommands(commandsLeft(told.background, eventsRef.current));
    } else if (told.atWork) {
      agentRef.current = { ...agentRef.current, atWork: true };
      beginOwnTurn(turnSession);
    } else {
      agentRests();
      endOwnTurn(turnSession);
    }
  }, [agentRests, turnSession]);
  const send = useCallback<SendRequest>(
    (text, shown, author, take) => sendInternal(text, undefined, shown, author, take),
    [sendInternal],
  );
  const sendInvestigation = useCallback((text: string, guard: InvestigationSendGuard, shown?: string) => sendInternal(text, guard, shown), [sendInternal]);

  /** Asks the agent to cancel and answers every request still waiting with `cancelled`, as the protocol requires. */
  const cancel = useCallback(() => {
    if (activeTurnRef.current) activeTurnRef.current.cancelRequested = true;
    refuseOpenAsk({ permissionDecisionTimerRef, pendingResolverRef, setPending });
    cutOffAllowedCalls(allowedCallsRef.current, push);
    const client = clientRef.current;
    const sessionId = sessionIdRef.current;
    if (client && sessionId) void client.cancel(sessionId);
  }, [push]);

  /**
   * Stop that holds whether the agent cooperates: the waiting request closes, every later request
   * is refused before any standing choice, and a turn still open after the grace ends the process.
   */
  const stopTurn = useCallback(() => {
    const active = activeTurnRef.current;
    if (!active || active.stopping) return;
    active.stopping = true;
    setTurnStopping(true);
    cancel();
    turnStopTimerRef.current = deadline(() => {
      turnStopTimerRef.current = null;
      if (activeTurnRef.current !== active) return;
      void reopenRef.current?.();
    }, TURN_STOP_GRACE_MS);
  }, [cancel]);

  /**
   * Whether a command the agent started still runs; `null` where that cannot be told and it may have
   * started one. What the agent still waits for counts, for its process is gone a moment before the
   * agent says that it goes on.
   */
  const leftRunning = useCallback(async (): Promise<boolean | null> => {
    const acpSessionId = acpSessionRef.current;
    if (acpSessionId === null) return false;
    if (agentRef.current.background > 0) {
      agentRef.current = { ...agentRef.current, mayHaveStartedACommand: true, wasTold: true };
      return true;
    }
    const { mayHaveStartedACommand } = agentRef.current;
    const pid = acpSessionPid(acpSessionId);
    const running = pid === null ? null : await agentLeftRunning(pid);
    if (running !== null && acpSessionRef.current === acpSessionId) {
      agentRef.current = { ...agentRef.current, mayHaveStartedACommand: agentRef.current.mayHaveStartedACommand || running, wasTold: true };
    }
    return running ?? (mayHaveStartedACommand ? null : false);
  }, []);

  /** Whether the person's own chat has a command to show: nothing is read for an agent that can have started none. */
  const commandRuns = useCallback(async () => {
    const { background, mayHaveStartedACommand } = agentRef.current;
    return (background > 0 || mayHaveStartedACommand) && await leftRunning() === true;
  }, [leftRunning]);

  /**
   * Every ending of the agent passes here, so one that nobody was `asked` about says what else it
   * ended. `running`: what was read of that already.
   */
  const stop = useCallback(async (asked = false, running: boolean | null | Promise<boolean | null> = asked ? false : leftRunning()) => {
    cutOffAllowedCalls(allowedCallsRef.current, push);
    allowedCallsRef.current.clear();
    finishTurn('cancelled', 'session_closed');
    // Bump first: closing mid-start would make `stop()` clean up nothing and `start()` create the process anyway.
    generationRef.current += 1;
    agentRests();

    // Order matters: close the pending permission first, then end the process. Reversed, it tries to
    // send an answer to something already dead.
    refuseOpenAsk({ permissionDecisionTimerRef, pendingResolverRef, setPending });
    closeOpenReceipts();
    setApprovedOntologyWriteTracked(null);
    // Release the lock even if it was starting — otherwise it can never start again.
    startingRef.current = false;
    clientRef.current?.dispose();
    clientRef.current = null;
    unlistenRef.current?.();
    unlistenRef.current = null;
    const acpSessionId = acpSessionRef.current;
    acpSessionRef.current = null;
    setAgentPid(null);
    setResting(null);
    sessionIdRef.current = null;
    setReportedPlan(null);
    if (acpSessionId) {
      // Read before the agent ends, for what it started ends with it.
      const endedWork = await running;
      await stopAcpSession(acpSessionId);
      noteGoesUnasked(false);
      if (endedWork !== false) onWorkEndedRef.current?.(endedWork === true);
    }
    setStatusTracked('idle');
  }, [agentRests, closeOpenReceipts, finishTurn, leftRunning, noteGoesUnasked, push, setApprovedOntologyWriteTracked, setResting, setStatusTracked]);

  /**
   * Ends a program that would write unasked while every write is to ask, and lets the conversation rest:
   * the next request opens it again with a program that is told to ask. False where none was ended.
   */
  const endForKeptAllow = useCallback(async () => {
    if (!(await isAllowKept())) return false;
    const [acpSessionId, session] = [acpSessionRef.current, sessionIdRef.current];
    if (acpSessionId === null) return false;
    if (eventsRef.current.some((event) => event.kind !== 'notice')) resumeIdRef.current = session ?? resumeIdRef.current;
    const ended = stop();
    push({ kind: 'notice', id: nextEventId(), text: 'allow-taken-back' });
    setResting({ session });
    const ending = ended.catch((error: unknown) => {
      // It may still write, so the next start or stop ends it first.
      acpSessionRef.current = acpSessionId;
      setResting(null);
      setError(error instanceof Error ? error.message : String(error));
      setStatusTracked('error');
    });
    endingRef.current = ending;
    await ending;
    if (endingRef.current === ending) endingRef.current = null;
    return true;
  }, [isAllowKept, push, setResting, setStatusTracked, stop]);

  const stopIdleChain = useCallback(async (running: boolean | null) => {
    const settled = statusRef.current === 'ready' || statusRef.current === 'error';
    if (!settled || !acpSessionRef.current || activeTurnRef.current || openAsksRef.current > 0) return;
    resumeIdRef.current = sessionIdRef.current;
    await stop(false, running);
  }, [stop]);

  const idleWhilePutAway = putAway && (status === 'ready' || status === 'error') && pending === null;
  // A request just closed still counts as open for a moment, and `stopIdleChain` ends no agent that has one.
  const whatRuns = useCallback((): Promise<boolean | null> => {
    const ask = async (): Promise<boolean | null> => (openAsksRef.current > 0 ? askChainRef.current.then(ask, ask) : leftRunning());
    return ask();
  }, [leftRunning]);
  const wasToldRunning = useCallback(() => agentRef.current.wasTold, []);
  const { stays, look } = useIdleStop({ isIdle: idleWhilePutAway, leftAtRest, whatRuns, wasTold: wasToldRunning, end: stopIdleChain });
  const staysFor = useMemo<StaysFor | null>(() => stays && {
    work: stays,
    commands,
    end: () => void stop(true),
    look,
  }, [commands, look, stays, stop]);

  // Updated in an effect: a ref write during render warns and can leave a mismatch where a render is discarded.
  useEffect(() => {
    startRef.current = start;
    autoDecideRef.current = autoDecide;
    turnReadOnlyRef.current = turnReadOnly;
    turnOutlivesScreenRef.current = turnOutlivesScreen;
    onToolSettledRef.current = onToolSettled;
    systemPromptAppendixRef.current = systemPromptAppendix;
    stopRef.current = stop;
    stopTurnRef.current = stopTurn;
    holdAskingModeRef.current = holdAskingMode;
    endForKeptAllowRef.current = endForKeptAllow;
    reopenRef.current = reopen;
    onWorkEndedRef.current = onWorkEnded;
    toldWorkRef.current = hearOfWork;
  }, [start, stop, stopTurn, holdAskingMode, endForKeptAllow, reopen, hearOfWork, setStatusTracked, autoDecide, turnReadOnly, turnOutlivesScreen, onToolSettled, systemPromptAppendix, onWorkEnded]);

  useEffect(() => {
    disposedRef.current = false;
    return () => {
      disposedRef.current = true;
      void stop();
    };
  }, [stop, setStatusTracked]);

  const shownChoices = useMemo(() => (askBeforeEveryWrite ? askingChoices(choices) : choices), [askBeforeEveryWrite, choices]);

  return {
    status,
    /** No agent runs and none starts until `reopen`; to the person the conversation is as ready as before. */
    resting: rest !== null,
    sessionId: rest?.session ?? sessionId,
    agentPid,
    staysFor,
    lastTurnUpdateAt,
    events,
    activeTurnReadOnly,
    activeTurnOutlivesScreen,
    turnStopping,
    error,
    /** The last Try again ended in the trouble it was meant to end. */
    failedAgain: error !== null && retriedError !== null && isSameTrouble(retriedError, error),
    slashCommands,
    diagnostics,
    download,
    pending,
    approvedOntologyWrite,
    sessions,
    sessionsUnreadable,
    choices: shownChoices,
    reportedPlan,
    // The rule, not this turn's state: a turn without undo asks anyway and says so in its own line.
    // Asking holds only once the agent is in a mode that asks too.
    writesWithoutCard: rememberChoices && !(askBeforeEveryWrite && isInAskingMode(choices) && !goesUnasked),
    chooseModel,
    chooseMode,
    start,
    send,
    sendInvestigation,
    cancel,
    stopTurn,
    stop,
    leftRunning,
    commandRuns,
    commands,
    switchSession,
    reopen,
    retry,
    restOn,
  };
}
