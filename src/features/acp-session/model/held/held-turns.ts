import type { ConversationShown, TurnId } from '@/shared/contract/conversations';
import { call } from '@/shared/lib/atlas-client/call';

import { nextEventId, type AcpEvent } from '../conversation/acp-events';
import { investigationPermissionVerified, type InvestigationSendGuard } from '../investigation/guard';
import { vaultWriteConsentOn } from '../runtime-wiring/vault-mcp-server';
import type { AcpSessionChoices } from '../session-choices/acp-session-choices';
import { unavailableTaskBaseline, type TaskBaselineCaptureResult } from '../tauri-task-baseline';
import type { AcpTurnCompletion, AcpTurnStart } from '../turns/acp-turn';
import { askAgent } from './conversation-calls';
import { endingOf, newTurn, tellObserver, turnWrites, type HeldTurn, type TurnTerms } from './held-turn';
import type { RowsReader } from './shown-rows';

export type RequestAuthor = 'person' | 'app';

export interface TurnWishes {
  runtimeId: string;
  vaultRoot: string | null;
  mcpServers: readonly unknown[] | undefined;
  onTurnStarted: ((turn: AcpTurnStart) => ((turn: AcpTurnCompletion) => void | Promise<void>) | null) | undefined;
  captureTaskBaseline: ((turn: AcpTurnStart) => Promise<TaskBaselineCaptureResult>) | undefined;
  turnReadOnly: ((turn: AcpTurnStart) => boolean) | undefined;
  turnOutlivesScreen: ((turn: AcpTurnStart) => boolean) | undefined;
}

/** What a turn is of, as it stands when it is asked. */
interface TurnsIn {
  held: { conversation: string; present: ConversationShown | null; rows: RowsReader; turnBeganAt: number | null } | null;
  /** Of the page's hold on the conversation: a step begun under an earlier one is late. */
  generation: number;
  isStarting: boolean;
  isChoosing: boolean;
  choices: AcpSessionChoices;
  /** The program says that writes go without asking. */
  isGateOff: () => boolean;
  wishes: TurnWishes;
}

interface TurnsTell {
  /** The transcript as it is drawn, for whoever watched the turn. */
  events: () => AcpEvent[];
  begins: () => void;
  changed: () => void;
  /** The app took the request. */
  taken: () => void;
  completed: () => void;
  /** The app refused the request of the turn that just ended, and nobody took its words back. */
  refused: (code: string) => void;
  /** It refused one because no agent runs, and its words wait for the next. */
  waitsForAgent: () => void;
  /** A line for the diagnostics. */
  say: (line: string) => void;
}

/** The app's refusal of a request whose agent rests, or is asked to end. */
export const NO_AGENT_RUNS = 'prompt-not-open';

/** What an investigation asks for that its session does not hold to any more. */
const CONTEXT_CHANGED: ReadonlySet<string> = new Set(['context_changed', 'membership_changed']);

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The turn of a conversation the app holds: who watches it, what the page keeps of it, and its stop. */
export function createTurns(now: () => TurnsIn, tell: TurnsTell) {
  let turn: HeldTurn | null = null;
  let past: HeldTurn | null = null;

  const rows = () => now().held?.present?.view.rows ?? [];
  const lastRow = () => rows().at(-1)?.id ?? 0;

  const finish = (ending: Pick<AcpTurnCompletion, 'outcome' | 'stopReason'>) => {
    const over = turn;
    if (!over) return;
    over.writes?.end();
    const events = tell.events();
    turn = null;
    past = over;
    if (ending.outcome === 'completed') tell.completed();
    void tellObserver(over, ending, events).then((failure) => {
      if (failure !== null) tell.say(failure);
    });
  };

  /** Rust refuses all it asks from now on, and ends a program that does not stop. */
  const stopAtAgent = ({ id, conversation }: HeldTurn) => {
    if (id !== null) void call('agent_turn_stop', { conversation, turn: id });
  };

  /** The app's name for the turn comes with its phase or with the answer to its request, whichever is first. A stop pressed before waits for it. */
  const name = (of: HeldTurn, id: TurnId) => {
    if (of.id !== null) return;
    of.id = id;
    if (of.isStopping) stopAtAgent(of);
  };

  /** The agent goes on by itself, as when a command it had left running ended, or since before this page was loaded. It works under the terms of the request before. */
  const ownTurn = (conversation: string, sessionId: string): HeldTurn => {
    const before = past?.start.sessionId === sessionId ? past : null;
    const { wishes: { runtimeId, vaultRoot }, held } = now();
    const asked = rows().findLast(({ body }) => body.kind === 'person');
    const request = asked?.body.kind === 'person' ? asked.body.request.text : '';
    const start = {
      runtimeId, vaultRoot, sessionId, startedAt: new Date((past === null ? held?.turnBeganAt : null) ?? Date.now()).toISOString(),
      userEventId: before?.start.userEventId ?? (asked && held ? held.rows.nameOf(asked.id) : ''),
      text: before?.start.text ?? request,
    };
    const terms = { observer: null, investigation: before?.investigation === true, readOnly: before?.readOnly === true, outlivesScreen: true };
    return { ...newTurn(conversation, start, lastRow(), terms), isClaimed: true };
  };

  /** The request of this page's turn keeps the name the page gave it once the app tells of it. */
  const claimRequest = () => {
    if (!turn || turn.isClaimed) return;
    const { start, after } = turn;
    const row = rows().findLast(({ id, body }) => id > after && body.kind === 'person' && body.request.text === start.text);
    if (!row) return;
    now().held?.rows.name(row.id, start.userEventId);
    turn.isClaimed = true;
  };

  /** The last request, where it never went: no row will hold its words. */
  const unsent = (): HeldTurn | null => {
    if (turn || !past || past.isClaimed || past.isHeard || past.conversation !== now().held?.conversation) return null;
    const { after, start } = past;
    const isTold = rows().some(({ id, body }) => id > after && body.kind === 'person' && body.request.text === start.text);
    return isTold ? null : past;
  };

  const isUndoMissing = (after: number) => rows().some(({ id, body }) =>
    id > after && body.kind === 'remark' && body.remark.kind === 'holder' && body.remark.says.kind === 'undo-unavailable');

  /** Brings the turn of this page to what the app tells of it. `isWhole`: it was told all at once, so what came between is unknown. */
  const follow = (isWhole: boolean) => {
    const { held, wishes: { vaultRoot } } = now();
    if (!held?.present) return;
    const { phase, session, lastTurn } = held.present.view;
    claimRequest();
    if (phase.kind !== 'working') {
      if (turn && (turn.isHeard || (isWhole && turn.isClaimed))) finish(endingOf(lastTurn));
      return;
    }
    if (turn?.isHeard && turn.id !== phase.turn) finish(endingOf(lastTurn));
    if (session === null) return;
    turn ??= ownTurn(held.conversation, session);
    name(turn, phase.turn);
    turn.isHeard = true;
    if (phase.stage === 'stopping') turn.isStopping = true;
    if (phase.stage !== 'preparing' && turn.writes === null && vaultRoot) turn.writes = turnWrites(vaultRoot, session, !isUndoMissing(turn.after));
  };

  const mayInvestigate = (guard: InvestigationSendGuard) => {
    const { held, choices, isChoosing, isGateOff, wishes: { runtimeId, mcpServers } } = now();
    return guard.runtimeId === runtimeId && !isChoosing && (held?.present?.view.cards.length ?? 0) === 0
      && investigationPermissionVerified(runtimeId, choices, vaultWriteConsentOn(mcpServers), isGateOff());
  };

  const baselineOf = async (start: AcpTurnStart): Promise<TaskBaselineCaptureResult | null> => {
    const { captureTaskBaseline } = now().wishes;
    if (!captureTaskBaseline) return null;
    try {
      return await captureTaskBaseline(start);
    } catch (error) {
      tell.say(`task-baseline: ${messageOf(error)}`);
      return unavailableTaskBaseline(start.startedAt, start.vaultRoot ?? '', [], ['capture_failed']);
    }
  };

  /** Why the turn must not reach the agent after all, once what it starts from is known. */
  const heldBack = async (current: HeldTurn, guard: InvestigationSendGuard | undefined, generation: number): Promise<string | null> => {
    current.taskBaseline = await baselineOf(current.start);
    const reasons = current.taskBaseline?.status === 'unavailable' ? current.taskBaseline.reasons : [];
    if (guard && !(mayInvestigate(guard) && await guard.revalidate().catch(() => false) && mayInvestigate(guard))) return 'investigation_context_changed';
    if (reasons.some((reason) => CONTEXT_CHANGED.has(reason))) return 'capture_context_changed';
    return now().generation !== generation || turn !== current || current.isStopping ? 'capture_cancelled' : null;
  };

  const termsOf = (start: AcpTurnStart, guard: InvestigationSendGuard | undefined): TurnTerms => {
    const { onTurnStarted, turnReadOnly, turnOutlivesScreen } = now().wishes;
    let observer: TurnTerms['observer'] = null;
    try {
      observer = onTurnStarted?.(start) ?? null;
    } catch (error) {
      tell.say(`analysis-capture: ${messageOf(error)}`);
    }
    return { observer, readOnly: turnReadOnly?.(start) === true, investigation: guard !== undefined, outlivesScreen: turnOutlivesScreen?.(start) === true };
  };

  const send = async (text: string, guard?: InvestigationSendGuard, shownAs?: string, author: RequestAuthor = guard || shownAs ? 'app' : 'person', take?: () => boolean, giveBack?: () => void): Promise<boolean> => {
    const { held, isStarting, generation, wishes: { runtimeId, vaultRoot } } = now();
    const view = held?.present?.view;
    if (!held || !view?.session || isStarting || turn || !text.trim()) return false;
    if (view.phase.kind !== 'ready' && (guard || view.phase.kind !== 'failed')) return false;
    if (guard && !mayInvestigate(guard)) return false;
    if (take?.() === false) return false;
    const { conversation } = held;
    const start: AcpTurnStart = { runtimeId, vaultRoot, sessionId: view.session, userEventId: nextEventId(), text, startedAt: new Date().toISOString() };
    const terms = termsOf(start, guard);
    const current: HeldTurn = {
      ...newTurn(conversation, start, lastRow(), terms),
      shownAs: { ...(shownAs ? { shown: shownAs } : {}), ...(author === 'person' ? { fromPerson: true } : {}) },
    };
    turn = current;
    tell.begins();
    const notSent = async () => {
      const why = await heldBack(current, guard, generation);
      if (why !== null) return { why, isRefused: false };
      const sent = await askAgent({
        conversation, text, shown: shownAs ?? null, author: author === 'person' ? 'person' : 'atlas',
        readsOnly: terms.readOnly || terms.investigation, isOnTheOrganization: false, wantsLargeAnswers: terms.observer !== null,
      });
      if (sent.kind === 'refused') return { why: sent.code ?? 'prompt-unknown', isRefused: true };
      tell.taken();
      name(current, sent.did.turn);
      return null;
    };
    const stayed = await notSent();
    // Told meanwhile that its own request was worked on, it went, whatever the answer was.
    if (stayed === null || (current.isHeard && current.isClaimed)) return true;
    if (turn !== current) return false;
    finish({ outcome: 'cancelled', stopReason: stayed.why });
    if (stayed.why === NO_AGENT_RUNS && giveBack) {
      past = null;
      tell.waitsForAgent();
      giveBack();
    } else if (stayed.isRefused) tell.refused(stayed.why);
    follow(false);
    tell.changed();
    return false;
  };

  const stop = (): boolean => {
    if (!turn || turn.isStopping) return false;
    turn.isStopping = true;
    stopAtAgent(turn);
    return true;
  };

  return { current: () => turn, unsent, finish, follow, claimRequest, send, stop };
}
