import type { Card, ConversationItem, ConversationShown, RowId } from '@/shared/contract/conversations';
import { agentUsage } from '@/entities/agent-usage';
import { prepareAcpAdapter } from '@/shared/lib/agent-chat/tauri-acp';
import { openStream } from '@/shared/lib/atlas-client/open-stream';
import { call } from '@/shared/lib/atlas-client/call';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import type { AcpWorkReceipt } from '@/shared/lib/meaning-transition/acp-work-receipt';
import { readAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';
import { holdFor, pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';
import { agentLeftRunning } from '@/shared/lib/work-status/agent-left-running';

import { nextEventId, type AcpEvent, type AcpSessionStatus } from '../conversation/acp-events';
import { investigationPermissionVerified, type InvestigationSendGuard } from '../investigation/guard';
import type { ReportedPlan } from '../investigation/reported-plan';
import type { PendingPermission } from '../permissions/ask-permission';
import type { AcpPermissionRequest } from '../permissions/permission-request';
import { hasVaultMcpServer, VAULT_MCP_SERVER_NAME, vaultWriteConsentOn } from '../runtime-wiring/vault-mcp-server';
import type { AcpSessionChoices } from '../session-choices/acp-session-choices';
import { rememberModel, rememberOfferedModels, rememberSeenMode, rememberStandsApart } from '../session-choices/remembered-choices';
import type { AcpSlashCommand } from '../session-choices/slash-commands';
import type { AcpSessionSummary } from '../session-summaries';
import { unavailableTaskBaseline, type TaskBaselineCaptureResult } from '../tauri-task-baseline';
import { mayStartACommand } from '../tool-calls/may-start-a-command';
import { isErrorEcho } from '../trouble/error-echo';
import type { AcpTurnCompletion, AcpTurnStart } from '../turns/acp-turn';
import { keepEndedEarly } from '../turns/ended-early';
import type { RequestAuthor } from '../turns/send-turn';
import { act, endLeftBehind, noteBegunHere, offerStart } from './conversation-calls';
import { take } from './held-conversation';
import { endingOf, newTurn, noteLargeAnswer, tellObserver, turnWrites, type HeldTurn, type TurnTerms } from './held-turn';
import { latest } from './latest';
import { shownRequest } from './shown-card';
import { createRowsReader, type RowsReader } from './shown-rows';
import { shownChoices, shownCommands, shownDiagnostics, shownDownload, shownError, shownPlan, shownSessions, shownStatus, usageReport } from './shown-state';
import { startInput, windowLabel, type StartsFrom, type StartWishes } from './start-input';
import { createWriteReceipts } from './write-receipts';

export interface HeldSessionOptions extends Omit<StartWishes, 'vaultRoot'> {
  runtimeLabel: string | null;
  vaultRoot: string | null;
  approvalSettleMs: number;
  onWorkReceipt: ((receipt: AcpWorkReceipt) => void) | undefined;
  onTurnStarted: ((turn: AcpTurnStart) => ((turn: AcpTurnCompletion) => void | Promise<void>) | null) | undefined;
  captureTaskBaseline: ((turn: AcpTurnStart) => Promise<TaskBaselineCaptureResult>) | undefined;
  turnReadOnly: ((turn: AcpTurnStart) => boolean) | undefined;
  turnOutlivesScreen: ((turn: AcpTurnStart) => boolean) | undefined;
  standsApart: boolean;
  putAway: boolean;
  onWorkEnded: ((known: boolean) => void) | undefined;
  folderHeld: boolean;
}

/** All a screen draws of the session. A part that did not change is the same object as before. */
export interface HeldShown {
  status: AcpSessionStatus;
  resting: boolean;
  sessionId: string | null;
  agentPid: number | null;
  lastTurnUpdateAt: number | null;
  events: AcpEvent[];
  activeTurnReadOnly: boolean;
  activeTurnOutlivesScreen: boolean;
  turnStopping: boolean;
  error: string | null;
  retriedError: string | null;
  slashCommands: AcpSlashCommand[];
  diagnostics: readonly string[];
  download: { mb: number | null } | null;
  pending: PendingPermission | null;
  approvedOntologyWrite: AcpPermissionRequest | null;
  sessions: AcpSessionSummary[];
  sessionsUnreadable: boolean;
  choices: AcpSessionChoices;
  reportedPlan: ReportedPlan | null;
  commands: readonly string[];
}

const NOTHING_HELD: HeldShown = {
  status: 'idle', resting: false, sessionId: null, agentPid: null, lastTurnUpdateAt: null, events: [],
  activeTurnReadOnly: false, activeTurnOutlivesScreen: false, turnStopping: false, error: null, retriedError: null,
  slashCommands: [], diagnostics: [], download: null, pending: null, approvedOntologyWrite: null, sessions: [], sessionsUnreadable: false,
  choices: { models: [], currentModelId: null, modes: [], currentModeId: null, unverifiedModeIds: [], droppedModeCount: 0 },
  reportedPlan: null, commands: [],
};

const TEXT_DRAW_MS = 50;
const AWAY_TEXT_DRAW_MS = 500;
const BYTES_PER_MB = 1024 * 1024;

/** Lines that say the agent may write without asking. */
const GATE_IS_OFF: ReadonlySet<string> = new Set(['gate-off', 'mode-moved', 'mode-not-set-back']);
const STILL_OPEN: ReadonlySet<string> = new Set(['pending', 'in_progress']);

const cutShort = (event: AcpEvent): AcpEvent =>
  (event.kind === 'tool' && !event.replayed && STILL_OPEN.has(event.status) ? { ...event, status: 'interrupted' } : event);

/** The conversation the app holds for this screen, as `openStream` keeps it told. */
interface Held {
  conversation: string;
  present: ConversationShown | null;
  rows: RowsReader;
  close: () => void;
}

export type HeldSession = ReturnType<typeof createHeldSession>;

/**
 * One conversation that Rust holds with an agent, as a screen reads it and acts on it. What is said,
 * asked and allowed is Rust's; here is only what a screen adds: which conversation it wants, the card
 * it already answered, who watches a turn, and what it remembers for the next start.
 */
export function createHeldSession(first: HeldSessionOptions) {
  let wishes = first;
  let shown = NOTHING_HELD;
  const listeners = new Set<() => void>();
  let held: Held | null = null;
  let turn: HeldTurn | null = null;
  let past: HeldTurn | null = null;
  /** Goes up whenever the screen lets go of what it held, so a step begun before it finds itself late. */
  let generation = 0;
  let isStarting = false;
  let isDisposed = false;
  /** Why no conversation could be held, where the app told no page of it. */
  let refusal: string | null = null;
  let fetched: { mb: number | null } | null = null;
  let opens: StartsFrom['opens'] = 'as-the-screen-says';
  let hasLostItsMode = false;
  let choosing = 0;
  /** Rows up to here were told before this program ran. */
  let programAfter = 0;
  let toldRunning: { pid: number; mayHaveStarted: boolean } | null = null;
  let said: string[] = [];
  const answered = new Set<number>();
  /** Rows in which the agent says in its own words the error the panel shows. */
  const echoes = new Set<RowId>();
  /** This start brought a conversation that takes a request. */
  let isOpened = false;
  let settling: CancelDelay | null = null;
  let undrawn: CancelDelay | null = null;
  const receipts = createWriteReceipts((receipt) => {
    try {
      wishes.onWorkReceipt?.(receipt);
    } catch (error) {
      reportWebviewError('unhandledrejection', error);
    }
  });

  const choicesOf = latest(shownChoices);
  const commandsOf = latest(shownCommands);
  const planOf = latest(shownPlan);
  const sessionsOf = latest(shownSessions);

  const publish = (next: Partial<HeldShown>) => {
    shown = { ...shown, ...next };
    listeners.forEach((listener) => listener());
  };

  const lastRow = () => held?.present?.view.rows.at(-1)?.id ?? 0;

  /** The rows, and the request that is on its way under them. */
  const eventsNow = (): AcpEvent[] => {
    const present = held?.present;
    if (!present) return shown.events;
    const { rows, phase } = present.view;
    // An agent tells its history again in one piece: until then the rows of before stand.
    if (rows.length === 0 && (isStarting || phase.kind === 'starting')) return shown.events;
    const events = held!.rows.read(echoes.size === 0 ? rows : rows.filter(({ id }) => !echoes.has(id)));
    if (turn && !turn.isClaimed) events.push({ kind: 'user', id: turn.start.userEventId, text: turn.start.text, ...turn.shownAs });
    return events;
  };
  const draw = () => {
    undrawn?.();
    undrawn = null;
    const present = held?.present ?? null;
    const view = present?.view;
    const opening = isStarting ? 'starting' as const : null;
    const error = opening ? null : refusal ?? (present && shownError(present));
    const events = eventsNow();
    receipts.settle(events);
    const status = opening ?? (refusal === null ? (turn && view?.phase.kind !== 'broken' ? 'thinking' : present ? shownStatus(present) : 'idle') : 'error');
    publish({
      status, events, error,
      resting: !opening && refusal === null && present !== null && view?.phase.kind === 'at-rest' && present.notStarted === null,
      sessionId: view?.session ?? null,
      agentPid: runningPid(),
      activeTurnReadOnly: turn?.readOnly === true,
      activeTurnOutlivesScreen: turn?.outlivesScreen === true,
      turnStopping: turn?.isStopping === true,
      lastTurnUpdateAt: turn ? shown.lastTurnUpdateAt : null,
      download: fetched ?? (present && shownDownload(present)),
      pending: pendingNow(),
      approvedOntologyWrite: isWriteOver(events) ? null : shown.approvedOntologyWrite,
      ...(present && view ? {
        diagnostics: [...shownDiagnostics(present), ...said],
        slashCommands: commandsOf(view),
        sessions: view.past.kind === 'not-asked' ? shown.sessions : sessionsOf(view, wishes.vaultRoot ?? ''),
        sessionsUnreadable: view.past.kind === 'unreadable',
        choices: choicesOf(view.offers, view.model, view.mode),
        reportedPlan: planOf(view),
        commands: view.waitsFor.commands,
      } : {}),
    });
  };

  const isWriteOver = (events: readonly AcpEvent[]) => {
    const call = shown.approvedOntologyWrite?.toolCallId;
    if (!turn || !call) return !turn;
    return events.some((event) => event.kind === 'tool' && event.id === call && !STILL_OPEN.has(event.status));
  };

  const drawSoon = () => {
    undrawn ??= pollAgain(draw, wishes.putAway ? AWAY_TEXT_DRAW_MS : TEXT_DRAW_MS);
  };

  const runningPid = () => {
    const present = held?.present;
    const phase = present?.view.phase;
    if (!present?.program || !phase || phase.kind === 'at-rest') return null;
    return phase.kind === 'broken' && phase.trouble.kind === 'program-ended' ? null : present.program.pid;
  };

  // ---- cards

  let cardShown: { card: Card; pending: PendingPermission } | null = null;
  const pendingNow = (): PendingPermission | null => {
    const card = held?.present?.view.cards.find(({ id }) => !answered.has(id));
    if (!card || turn?.isStopping) return null;
    if (cardShown?.card !== card) cardShown = { card, pending: pendingOf(card) };
    return cardShown.pending;
  };

  const pendingOf = (card: Card): PendingPermission => {
    const request = shownRequest(card, hasVaultMcpServer(wishes.mcpServers) ? VAULT_MCP_SERVER_NAME : null);
    const { sessionId, vaultRoot, userEventId, text } = turn?.start ?? {};
    const origin: PendingPermission['origin'] = {
      sessionGeneration: generation,
      turn: sessionId === undefined ? null : { sessionId, vaultRoot: vaultRoot ?? null, userEventId: userEventId ?? '', text: text ?? '' },
      task: text === undefined ? null : { outcome: text, nonGoals: null, structure: 'unstructured' },
      taskBaseline: turn?.taskBaseline ?? null,
    };
    const answer = (option: string | null, allowsLaterRemovals = false) => answerCard(card, { request, origin }, option, allowsLaterRemovals);
    const allows = card.allowing[0] ?? null;
    return {
      request, origin,
      ...(card.because.kind === 'removals' ? { removals: { slugs: card.because.concepts, allowRest: () => answer(allows, true) } } : {}),
      resolve: (option) => answer(option),
    };
  };

  const answerCard = (card: Card, asked: Pick<PendingPermission, 'request' | 'origin'>, option: string | null, allowsLaterRemovals: boolean) => {
    const at = generation;
    if (answered.has(card.id) || !held) return;
    answered.add(card.id);
    const isWrite = asked.request.reviewKind === 'ontology-write';
    const isAllowed = option !== null && card.allowing.includes(option);
    const send = async () => {
      settling = null;
      if (generation !== at || !held) return;
      const { conversation } = held;
      const sent = await act('request_answer', { conversation, card: card.id, option, allowsLaterRemovals });
      if (sent.kind === 'done') {
        if (isWrite && isAllowed) receipts.decided(asked, 'allowed', wishes.runtimeId);
      } else if (generation === at) {
        // Still open in the app: the card comes back.
        answered.delete(card.id);
        cardShown = null;
        publish({ approvedOntologyWrite: null });
        draw();
      }
    };
    if (isWrite && !isAllowed) receipts.decided(asked, 'rejected', wishes.runtimeId);
    publish({ approvedOntologyWrite: isWrite && isAllowed ? asked.request : null });
    draw();
    if (isWrite && isAllowed && wishes.approvalSettleMs > 0) settling = holdFor(() => void send(), wishes.approvalSettleMs);
    else void send();
  };

  // ---- turns

  const finishTurn = (ending: Pick<AcpTurnCompletion, 'outcome' | 'stopReason'>) => {
    const over = turn;
    if (!over) return;
    over.writes?.end();
    const events = eventsNow();
    turn = null;
    past = over;
    if (ending.outcome === 'completed') publish({ retriedError: null });
    void tellObserver(over, ending, events).then((failure) => {
      if (failure !== null) said.push(failure);
    });
  };

  /** The agent goes on by itself: a command it had left running ended. It works under the terms of the request before. */
  const ownTurn = (sessionId: string): HeldTurn => {
    const before = past?.start.sessionId === sessionId ? past : null;
    const { runtimeId, vaultRoot } = wishes;
    const start = { runtimeId, vaultRoot, sessionId, userEventId: before?.start.userEventId ?? '', text: before?.start.text ?? '', startedAt: new Date().toISOString() };
    const terms = { observer: null, investigation: before?.investigation === true, readOnly: before?.readOnly === true, outlivesScreen: true };
    return { ...newTurn(start, lastRow(), terms), isClaimed: true };
  };

  /** The request of this page's turn keeps the name the page gave it once the app tells of it. */
  const claimRequest = ({ view: { rows } }: ConversationShown) => {
    if (!turn || turn.isClaimed) return;
    const { start, after } = turn;
    const row = rows.findLast(({ id, body }) => id > after && body.kind === 'person' && body.request.text === start.text);
    if (!row) return;
    held?.rows.name(row.id, start.userEventId);
    turn.isClaimed = true;
  };

  /** Brings the turn of this page to what the app tells of it. `isWhole`: it was told all at once, so what came between is unknown. */
  const followTurn = (present: ConversationShown, isWhole: boolean) => {
    const { phase, session, lastTurn } = present.view;
    claimRequest(present);
    if (phase.kind !== 'working') {
      if (turn && (turn.isHeard || (isWhole && turn.isClaimed))) finishTurn(endingOf(lastTurn));
      return;
    }
    if (turn?.isHeard && turn.id !== phase.turn) finishTurn(endingOf(lastTurn));
    if (session === null) return;
    turn ??= ownTurn(session);
    if (turn.id === null) {
      turn.id = phase.turn;
      // Pressed before the app had a name for the turn.
      if (turn.isStopping && held) void call('agent_turn_stop', { conversation: held.conversation, turn: turn.id });
    }
    turn.isHeard = true;
    if (phase.stage === 'stopping') turn.isStopping = true;
    if (phase.stage !== 'preparing' && turn.writes === null && wishes.vaultRoot) turn.writes = turnWrites(wishes.vaultRoot, session, !isUndoMissing(turn.after));
  };

  const isUndoMissing = (after: number) => (held?.present?.view.rows ?? []).some(({ id, body }) =>
    id > after && body.kind === 'remark' && body.remark.kind === 'holder' && body.remark.says.kind === 'undo-unavailable');

  const isGateOff = () => shown.events.slice(-Math.max(0, lastRow() - programAfter)).some((event) => event.kind === 'notice' && GATE_IS_OFF.has(event.text));

  const mayInvestigate = (guard: InvestigationSendGuard) => guard.runtimeId === wishes.runtimeId && choosing === 0
    && (held?.present?.view.cards.length ?? 0) === 0
    && investigationPermissionVerified(wishes.runtimeId, shown.choices, vaultWriteConsentOn(wishes.mcpServers), isGateOff());

  const baselineOf = async (start: AcpTurnStart): Promise<TaskBaselineCaptureResult | null> => {
    if (!wishes.captureTaskBaseline) return null;
    try {
      return await wishes.captureTaskBaseline(start);
    } catch (error) {
      said.push(`task-baseline: ${error instanceof Error ? error.message : String(error)}`);
      return unavailableTaskBaseline(start.startedAt, start.vaultRoot ?? '', [], ['capture_failed']);
    }
  };

  /** Why the turn must not reach the agent after all, once what it starts from is known. */
  const heldBack = async (current: HeldTurn, guard: InvestigationSendGuard | undefined, at: number): Promise<string | null> => {
    const { start } = current;
    current.taskBaseline = await baselineOf(start);
    const reasons = current.taskBaseline?.status === 'unavailable' ? current.taskBaseline.reasons : [];
    if (guard && !(mayInvestigate(guard) && await guard.revalidate().catch(() => false) && mayInvestigate(guard))) return 'investigation_context_changed';
    if (reasons.some((reason) => reason === 'context_changed' || reason === 'membership_changed')) return 'capture_context_changed';
    return generation !== at || turn !== current || current.isStopping ? 'capture_cancelled' : null;
  };

  const send = async (text: string, guard?: InvestigationSendGuard, shownAs?: string, author: RequestAuthor = guard || shownAs ? 'app' : 'person'): Promise<boolean> => {
    const view = held?.present?.view;
    if (!held || !view?.session || isStarting || turn || !text.trim()) return false;
    if (view.phase.kind !== 'ready' && view.phase.kind !== 'failed') return false;
    if (guard && (view.phase.kind !== 'ready' || !mayInvestigate(guard))) return false;
    const at = generation;
    const { conversation } = held;
    const { runtimeId, vaultRoot } = wishes;
    const start: AcpTurnStart = { runtimeId, vaultRoot, sessionId: view.session, userEventId: nextEventId(), text, startedAt: new Date().toISOString() };
    let observer: TurnTerms['observer'] = null;
    try {
      observer = wishes.onTurnStarted?.(start) ?? null;
    } catch (error) {
      said.push(`analysis-capture: ${error instanceof Error ? error.message : String(error)}`);
    }
    const readOnly = wishes.turnReadOnly?.(start) === true;
    const terms = { observer, readOnly, investigation: guard !== undefined, outlivesScreen: wishes.turnOutlivesScreen?.(start) === true };
    const current: HeldTurn = { ...newTurn(start, lastRow(), terms), shownAs: { ...(shownAs ? { shown: shownAs } : {}), ...(author === 'person' ? { fromPerson: true } : {}) } };
    turn = current;
    publish({ lastTurnUpdateAt: Date.now() });
    draw();
    const notSent = async () => {
      const why = await heldBack(current, guard, at);
      if (why !== null) return why;
      const sent = await act('agent_prompt', {
        conversation, text, shown: shownAs ?? null, author: author === 'person' ? 'person' : 'atlas',
        readsOnly: readOnly || guard !== undefined, isOnTheOrganization: false, wantsLargeAnswers: observer !== null,
      });
      if (sent.kind === 'refused') return sent.code ?? 'prompt-unknown';
      hasLostItsMode = false;
      current.id ??= sent.did.turn;
      return null;
    };
    const why = await notSent();
    // Told meanwhile that its own request was worked on, it went, whatever the answer was.
    if (why === null || (current.isHeard && current.isClaimed)) return true;
    if (turn !== current) return false;
    finishTurn({ outcome: 'cancelled', stopReason: why });
    if (held?.present) followTurn(held.present, false);
    draw();
    return false;
  };

  /** Rust refuses all it asks from now on, and ends a program that does not stop. */
  const stopTurn = () => {
    if (!turn || turn.isStopping) return;
    turn.isStopping = true;
    settling?.();
    settling = null;
    if (held && turn.id !== null) void call('agent_turn_stop', { conversation: held.conversation, turn: turn.id });
    draw();
  };

  // ---- what the app tells

  /** For the next start and for other screens. All of it may be told again. */
  const keep = ({ view, remembered, keptModel }: ConversationShown) => {
    const { runtimeId, runtimeLabel, vaultRoot } = wishes;
    if (view.session !== null) agentUsage.record({ runtimeId, name: runtimeLabel }, usageReport(view.session, view.usage));
    if (view.offers.models.length > 0) rememberOfferedModels(runtimeId, view.offers.models);
    if (keptModel !== null) rememberModel(vaultRoot, runtimeId, keptModel);
    for (const one of remembered) keepRemembered(one);
  };

  const keepRemembered = (one: ConversationShown['remembered'][number]) => {
    if (one.kind === 'seen-mode') return rememberSeenMode(one.session, one.mode);
    const how = one.how === 'on-refusal' ? 'refused' : one.how === 'failed' ? 'failed' : 'stopped';
    keepEndedEarly(one.session, { text: one.text, repeat: one.repeat, how });
  };

  const hearPhase = (present: ConversationShown, isWhole: boolean) => {
    const { phase, session, rows } = present.view;
    if (phase.kind !== 'at-rest' || present.notStarted !== null) isStarting = false;
    if (phase.kind === 'ready' && !isOpened) {
      isOpened = true;
      const asked = opens === 'blank' ? null : opens === 'as-the-screen-says' ? wishes.resumeFirst : opens.session;
      if (wishes.standsApart && session !== null && session !== asked) rememberStandsApart(session);
      if (opens !== 'blank') opens = 'as-the-screen-says';
    }
    if (phase.kind === 'failed' || phase.kind === 'broken') {
      if (phase.trouble.kind === 'mode-not-taken') hasLostItsMode = true;
      const last = rows.at(-1);
      if (last?.body.kind === 'agent' && isErrorEcho(last.body.text, shownError(present))) echoes.add(last.id);
    }
    followTurn(present, isWhole);
  };

  const hear = (present: ConversationShown, item: ConversationItem) => {
    if (item.kind === 'program') {
      programAfter = lastRow();
      toldRunning = null;
    } else if (item.kind === 'remembered') keepRemembered(item.remembered);
    else if (item.kind === 'model-kept') rememberModel(wishes.vaultRoot, wishes.runtimeId, item.model);
    else if (item.kind === 'changed') {
      if (item.change.kind === 'usage' && present.view.session !== null) agentUsage.record({ runtimeId: wishes.runtimeId, name: wishes.runtimeLabel }, usageReport(present.view.session, item.change.usage));
      else if (item.change.kind === 'large-answer') noteLargeAnswer(turn, item.change);
      else if (item.change.kind === 'offers') rememberOfferedModels(wishes.runtimeId, item.change.offers.models);
    }
    if (item.kind === 'not-started' || (item.kind === 'changed' && item.change.kind === 'phase')) hearPhase(present, false);
    else if (item.kind === 'changed' && item.change.kind === 'row') claimRequest(present);
  };

  const attach = (conversation: string) => {
    const rows = createRowsReader(conversation, () => vaultWriteConsentOn(wishes.mcpServers));
    const mine: Held = { conversation, present: null, rows, close: () => {} };
    held = mine;
    mine.close = openStream('agent_conversation', { conversation }, {
      onSnapshot(snapshot) {
        if (held !== mine) return;
        mine.present = snapshot;
        keep(snapshot);
        hearPhase(snapshot, true);
        if (turn) publish({ lastTurnUpdateAt: Date.now() });
        draw();
      },
      onItem(item) {
        if (held !== mine || !mine.present) return;
        take(mine.present, item);
        if (turn) shown = { ...shown, lastTurnUpdateAt: Date.now() };
        // Text comes in many small pieces, and each drawing goes over the whole conversation.
        if (item.kind === 'changed' && item.change.kind === 'row' && item.change.change.kind === 'joined') return drawSoon();
        hear(mine.present, item);
        draw();
      },
      onFailed({ code }) {
        if (held !== mine) return;
        letGo();
        refusal = code;
        draw();
      },
    });
  };

  // ---- starting and ending

  /** Nothing of the conversation is heard any more; what was said stays drawn. */
  const letGo = () => {
    generation += 1;
    settling?.();
    settling = null;
    finishTurn({ outcome: 'cancelled', stopReason: 'session_closed' });
    receipts.close();
    const events = eventsNow().map(cutShort);
    held?.close();
    held = null;
    answered.clear();
    echoes.clear();
    cardShown = null;
    isStarting = false;
    fetched = null;
    publish({ events, approvedOntologyWrite: null, reportedPlan: null });
  };

  const begin = async (conversation: string | null) => {
    const { vaultRoot } = wishes;
    if (!vaultRoot) return;
    const at = generation;
    const isStale = () => generation !== at || isDisposed;
    const fail = (why: string) => {
      if (isStale()) return;
      isStarting = false;
      fetched = null;
      refusal = why;
      draw();
    };
    isStarting = true;
    isOpened = false;
    refusal = null;
    said = [];
    draw();
    try {
      await prepareAcpAdapter(wishes.runtimeId, (bytes) => {
        if (isStale()) return;
        fetched = { mb: bytes === null ? null : Math.floor(bytes / BYTES_PER_MB) };
        draw();
      });
    } catch (error) {
      return fail(error instanceof Error ? error.message : String(error));
    }
    if (isStale()) return;
    fetched = null;
    await Promise.all([endLeftBehind(windowLabel()), tellAsking()]);
    if (isStale()) return;
    const offered = await offerStart(startInput({ ...wishes, vaultRoot }, { conversation, opens, hasLostItsMode }));
    if (offered.kind === 'refused') return fail(offered.code);
    if (isStale()) return;
    noteBegunHere(offered.conversation);
    const began = await offered.begin();
    if (isStale()) return void act('agent_end', { conversation: offered.conversation, keeps: 'nothing' });
    // The app holds the conversation of a program that did not start, and tells why.
    if (began.kind === 'refused' && began.code !== 'agent-program-failed') return fail(began.code ?? 'agent-start-unknown');
    if (held === null) attach(offered.conversation);
  };

  const start = async () => {
    if (!wishes.vaultRoot || isDisposed || wishes.folderHeld || held || isStarting) return;
    await begin(null);
  };

  /** Every ending of the agent passes here, so one that nobody was `asked` about says what else it ended. */
  const endAgent = async (conversation: string, keeps: 'nothing' | 'what-was-said', running: boolean | null) => {
    const ended = await act('agent_end', { conversation, keeps });
    if (ended.kind === 'refused' && ended.code !== 'conversation-gone') reportWebviewError('unhandledrejection', new Error(`agent_end: ${ended.code ?? 'unknown'}`));
    if (running !== false) wishes.onWorkEnded?.(running === true);
  };

  const stop = async (asked = false) => {
    const conversation = held?.conversation;
    const running = asked || !conversation ? false : leftRunning();
    letGo();
    refusal = null;
    draw();
    if (conversation) await endAgent(conversation, 'nothing', await running);
  };

  const leaveFor = async (session: string | null, asked?: boolean) => {
    const stopped = stop(asked);
    isStarting = true;
    opens = session === null ? 'blank' : { session };
    publish({ events: [], retriedError: null, choices: NOTHING_HELD.choices });
    draw();
    const at = generation;
    await stopped;
    if (generation !== at) return false;
    isStarting = false;
    return true;
  };

  const switchSession = async (session: string | null, asked?: boolean) => {
    if (await leaveFor(session, asked)) await start();
  };

  const restOn = (session: string): Promise<void> | null => {
    if (turn || (held?.present?.view.cards.length ?? 0) > 0) return null;
    const now = held?.present?.view.session ?? (typeof opens === 'object' ? opens.session : null);
    if (now === session) return null;
    return leaveFor(session).then((isMine) => {
      if (isMine) draw();
    });
  };

  /** Ends the program alone: the conversation rests, and begins again with what was said. */
  const rest = async (running: boolean | null) => {
    if (held && runningPid() !== null) await endAgent(held.conversation, 'what-was-said', running);
  };

  const reopen = async (asked?: boolean) => {
    const present = held?.present;
    const wasSaid = present?.view.rows.some(({ body }) => body.kind !== 'remark') === true;
    if (!held || !present || !wasSaid || present.view.session === null) {
      await stop(asked);
      return start();
    }
    if (wishes.folderHeld || isDisposed) return;
    const { conversation } = held;
    opens = { session: present.view.session };
    isStarting = true;
    const running = asked ? false : leftRunning();
    draw();
    const at = generation;
    await rest(await running);
    if (generation === at) await begin(conversation);
  };

  const retry = async () => {
    if (shown.status === 'starting') return;
    publish({ retriedError: shown.error });
    await reopen();
  };

  const choose = async (of: { kind: 'model'; model: string } | { kind: 'mode'; mode: string }) => {
    if (!held) return;
    choosing += 1;
    await act('agent_choice', { conversation: held.conversation, of });
    choosing -= 1;
  };

  /** Whether a command the agent started still runs; `null` where that cannot be told and it may have started one. */
  const leftRunning = async (): Promise<boolean | null> => {
    const pid = runningPid();
    const present = held?.present;
    if (pid === null || !present) return false;
    if (present.view.waitsFor.count > 0) {
      toldRunning = { pid, mayHaveStarted: true };
      return true;
    }
    const mayHave = mayHaveStarted();
    const running = await agentLeftRunning(pid);
    if (running !== null && runningPid() === pid) toldRunning = { pid, mayHaveStarted: mayHave || running };
    return running ?? (mayHave ? null : false);
  };

  const mayHaveStarted = () => toldRunning?.mayHaveStarted === true || (held?.present?.view.rows ?? []).some(({ id, body }) =>
    id > programAfter && body.kind === 'call' && body.call.told === 'live'
    && mayStartACommand({ title: body.call.title, toolKind: body.call.kind, rawInput: body.call.input ?? undefined }));

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    read: () => shown,
    /** Takes the newest options of the screen. */
    wish(next: HeldSessionOptions) {
      const isBack = wishes.putAway && !next.putAway;
      wishes = next;
      if (isBack && undrawn) draw();
    },
    /** The screen is there, also again after React took it down to look. */
    open() {
      isDisposed = false;
    },
    dispose() {
      isDisposed = true;
      void stop();
    },
    start, stop, reopen, retry, switchSession, restOn, stopTurn, leftRunning, rest,
    send: (text: string, shownAs?: string, author?: RequestAuthor) => send(text, undefined, shownAs, author),
    sendInvestigation: (text: string, guard: InvestigationSendGuard, shownAs?: string) => send(text, guard, shownAs),
    chooseModel: (model: string) => choose({ kind: 'model', model }),
    chooseMode: (mode: string) => choose({ kind: 'mode', mode }),
    /** Nothing is read for an agent that can have started none. */
    commandRuns: async () => ((held?.present?.view.waitsFor.count ?? 0) > 0 || mayHaveStarted()) && await leftRunning() === true,
    /** Something was once told of what runs under this program. */
    wasToldRunning: () => toldRunning !== null,
    isAtRest: () => !turn && (held?.present?.view.cards.length ?? 0) === 0,
  };
}

/** The person's setting, which the app asks by from the next request on. */
export async function tellAsking(): Promise<void> {
  await call('agents_asking', { everyWrite: readAskBeforeEveryWrite() });
}
