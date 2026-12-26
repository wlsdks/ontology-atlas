import type { ConversationItem, ConversationShown, RowId } from '@/shared/contract/conversations';
import { prepareAcpAdapter } from '@/shared/lib/agent-chat/tauri-acp';
import { tellAsking } from '@/shared/lib/agent-chat/tell-asking';
import { openStream } from '@/shared/lib/atlas-client/open-stream';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import type { AcpWorkReceipt } from '@/shared/lib/meaning-transition/acp-work-receipt';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';

import type { AcpEvent, AcpSessionStatus } from '../conversation/acp-events';
import type { InvestigationSendGuard } from '../investigation/guard';
import type { ReportedPlan } from '../investigation/reported-plan';
import type { PendingPermission } from '../permissions/ask-permission';
import type { AcpPermissionRequest } from '../permissions/permission-request';
import { vaultWriteConsentOn } from '../runtime-wiring/vault-mcp-server';
import type { AcpSessionChoices } from '../session-choices/acp-session-choices';
import { rememberStandsApart } from '../session-choices/remembered-choices';
import type { AcpSlashCommand } from '../session-choices/slash-commands';
import type { AcpSessionSummary } from '../session-summaries';
import { AGENT_STILL_RUNS } from '../trouble/acp-trouble';
import { isErrorEcho } from '../trouble/error-echo';
import { createCardAnswers } from './card-answers';
import { chooseForAgent, endConversation, noteHeldHere, offerStart, takeLeftBehind, type EndedBy, type WentOn } from './conversation-calls';
import { take } from './held-conversation';
import { noteLargeAnswer } from './held-turn';
import { createTurns, NO_AGENT_RUNS, type RequestAuthor, type TurnWishes } from './held-turns';
import { latest } from './latest';
import { createLeftRunning } from './left-running';
import { rememberItem, rememberTold } from './remember-told';
import { createRowsReader, STILL_OPEN, type RowsReader } from './shown-rows';
import { shownChoices, shownCommands, shownDiagnostics, shownDownload, shownError, shownPlan, shownSessions, shownStatus } from './shown-state';
import { startInput, windowLabel, type StartsFrom, type StartWishes } from './start-input';
import { createWriteReceipts } from './write-receipts';

export interface HeldSessionOptions extends Omit<StartWishes, 'vaultRoot'>, TurnWishes {
  runtimeLabel: string | null;
  vaultRoot: string | null;
  approvalSettleMs: number;
  onWorkReceipt: ((receipt: AcpWorkReceipt) => void) | undefined;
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
  /** When the open turn began, before this page was loaded or not; null with none open. */
  turnStartedAt: number | null;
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
  status: 'idle', resting: false, sessionId: null, agentPid: null, lastTurnUpdateAt: null, turnStartedAt: null, events: [],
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

const cutShort = (event: AcpEvent): AcpEvent =>
  (event.kind === 'tool' && !event.replayed && STILL_OPEN.has(event.status) ? { ...event, status: 'interrupted' } : event);

/** The conversation the app holds for this screen, as `openStream` keeps it told. */
interface Held {
  conversation: string;
  present: ConversationShown | null;
  rows: RowsReader;
  /** When the turn began that was open as this page took it back. */
  turnBeganAt: number | null;
  close: () => void;
}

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
  /** Goes up whenever the screen lets go of what it held, so a step begun before it finds itself late. */
  let generation = 0;
  let isStarting = false;
  let isDisposed = false;
  /** Why no conversation could be held, where the app told no page of it. */
  let refusal: string | null = null;
  /** Why the app did not take the last request, until another is sent. */
  let unsentWhy: string | null = null;
  /** The program was asked to end, or the app says that none runs, and what was said stays: the app takes no request until another begins. */
  let isAskedToRest = false;
  let fetched: { mb: number | null } | null = null;
  let opens: StartsFrom['opens'] = 'as-the-screen-says';
  let hasLostItsMode = false;
  let choosing = 0;
  let said: string[] = [];
  /** Rows in which the agent says in its own words the error the panel shows. */
  const echoes = new Set<RowId>();
  /** This start brought a conversation that takes a request. */
  let isOpened = false;
  let undrawn: CancelDelay | null = null;
  /** The ends asked of the app: the next program of this screen starts after them. */
  let ending: Promise<unknown> = Promise.resolve();
  /** Conversations whose program was asked to end and is not known to have ended, each with why. */
  const leaving = new Map<string, string>();
  const stillRuns = () => [...leaving.values()][0] ?? null;
  const receipts = createWriteReceipts((receipt) => {
    try {
      wishes.onWorkReceipt?.(receipt);
    } catch (error) {
      reportWebviewError('unhandledrejection', error);
    }
  });

  const leftRunning = createLeftRunning(() => held?.present ?? null);
  const cards = createCardAnswers(() => (held?.present ? { conversation: held.conversation, present: held.present, turn: turns.current(), generation, wishes } : null), receipts, () => draw());
  const choicesOf = latest(shownChoices);
  const commandsOf = latest(shownCommands);
  const planOf = latest(shownPlan);
  const sessionsOf = latest(shownSessions);

  const publish = (next: Partial<HeldShown>) => {
    shown = { ...shown, ...next };
    listeners.forEach((listener) => listener());
  };

  /** The rows, and the request that is on its way under them. */
  const eventsNow = (): AcpEvent[] => {
    const present = held?.present;
    if (!present) return shown.events;
    const { rows, phase } = present.view;
    // An agent tells its history again in one piece: until then the rows of before stand.
    if (rows.length === 0 && (isStarting || phase.kind === 'starting')) return shown.events;
    const events = held!.rows.read(echoes.size === 0 ? rows : rows.filter(({ id }) => !echoes.has(id)));
    const turn = turns.current() ?? turns.unsent();
    if (turn && !turn.isClaimed) events.push({ kind: 'user', id: turn.start.userEventId, text: turn.start.text, ...turn.shownAs });
    return events;
  };
  const draw = () => {
    undrawn?.();
    undrawn = null;
    const present = held?.present ?? null;
    const view = present?.view;
    const turn = turns.current();
    const opening = isStarting ? 'starting' as const : null;
    // Not while a request is on its way, and not where one stayed whose words nobody has: that is said instead.
    const isResting = !opening && refusal === null && turn === null && unsentWhy !== NO_AGENT_RUNS
      && present !== null && present.notStarted === null && (isAskedToRest || view?.phase.kind === 'at-rest');
    const refused = refusal ?? (present && shownError(present)) ?? (isResting ? null : unsentWhy);
    const error = opening ? null : refused;
    const events = eventsNow();
    receipts.settle(events);
    const status = opening ?? (refusal === null && (refused === null || refused !== unsentWhy) ? (turn && view?.phase.kind !== 'broken' ? 'thinking' : present ? shownStatus(present) : 'idle') : 'error');
    publish({
      status, events, error,
      resting: isResting,
      sessionId: view?.session ?? null,
      agentPid: leftRunning.pid(),
      activeTurnReadOnly: turn?.readOnly === true,
      activeTurnOutlivesScreen: turn?.outlivesScreen === true,
      turnStopping: turn?.isStopping === true,
      lastTurnUpdateAt: turn ? shown.lastTurnUpdateAt : null,
      turnStartedAt: turn ? Date.parse(turn.start.startedAt) : null,
      download: fetched ?? (present && shownDownload(present)),
      pending: cards.pending(),
      approvedOntologyWrite: cards.approvedWrite(events),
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

  const drawSoon = () => {
    undrawn ??= pollAgain(draw, wishes.putAway ? AWAY_TEXT_DRAW_MS : TEXT_DRAW_MS);
  };

  // ---- turns

  const isGateOff = () => {
    const after = leftRunning.programAfter();
    const told = held?.present?.view.rows.filter(({ id }) => id > after) ?? [];
    return (held?.rows.read(told) ?? []).some((event) => event.kind === 'notice' && GATE_IS_OFF.has(event.text));
  };

  const turns = createTurns(
    () => ({ held, generation, isStarting, isChoosing: choosing > 0, choices: shown.choices, isGateOff, wishes }),
    {
      events: () => eventsNow(),
      begins() {
        unsentWhy = null;
        publish({ lastTurnUpdateAt: Date.now() });
        draw();
      },
      changed: () => draw(),
      taken: () => { hasLostItsMode = false; },
      completed: () => publish({ retriedError: null }),
      refused: (code) => { unsentWhy = code; },
      waitsForAgent: () => { isAskedToRest = held?.present?.view.phase.kind !== 'broken'; },
      say: (line) => { said.push(line); },
    },
  );

  const stopTurn = () => {
    if (!turns.stop()) return;
    cards.hold();
    draw();
  };

  // ---- what the app tells

  const hearPhase = (present: ConversationShown, isWhole: boolean) => {
    const { phase, session, rows } = present.view;
    if (phase.kind !== 'at-rest' || present.notStarted !== null) isStarting = false;
    if (phase.kind === 'at-rest' && held) leaving.delete(held.conversation);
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
    turns.follow(isWhole);
  };

  const hear = (present: ConversationShown, item: ConversationItem) => {
    if (item.kind === 'program') {
      isAskedToRest = false;
      leftRunning.begins();
    }
    else if (item.kind === 'changed' && item.change.kind === 'large-answer') noteLargeAnswer(turns.current(), item.change);
    else if (item.kind === 'changed' && item.change.kind === 'applied-unasked') cards.appliedUnasked(item.change.question);
    rememberItem(item, present.view.session, wishes);
    if (item.kind === 'not-started' || (item.kind === 'changed' && item.change.kind === 'phase')) hearPhase(present, false);
    else if (item.kind === 'changed' && item.change.kind === 'row') turns.claimRequest();
  };

  /** `goesOn`: taken back as it stands, so its first snapshot says what it does. A start's says so once its program is told. */
  const attach = (conversation: string, goesOn: WentOn | null = null) => {
    const rows = createRowsReader(conversation, () => vaultWriteConsentOn(wishes.mcpServers));
    const mine: Held = { conversation, present: null, rows, turnBeganAt: goesOn?.turnBeganAt ?? null, close: () => {} };
    held = mine;
    mine.close = openStream('agent_conversation', { conversation }, {
      onSnapshot(snapshot) {
        if (held !== mine) return;
        mine.present = snapshot;
        if (goesOn) isStarting = false;
        rememberTold(snapshot, wishes);
        hearPhase(snapshot, true);
        if (turns.current()) publish({ lastTurnUpdateAt: Date.now() });
        draw();
      },
      onItem(item) {
        if (held !== mine || !mine.present) return;
        take(mine.present, item);
        if (turns.current()) shown = { ...shown, lastTurnUpdateAt: Date.now() };
        // Text comes in many small pieces, and each drawing goes over the whole conversation.
        if (item.kind === 'changed' && item.change.kind === 'row' && item.change.change.kind === 'joined') return drawSoon();
        hear(mine.present, item);
        draw();
      },
      onFailed({ code }) {
        if (held !== mine) return;
        const session = mine.present?.view.session ?? null;
        if (code === 'conversation-gone') letGo();
        else void end('nobody');
        // The next start goes on with what was said.
        if (session !== null) opens = { session };
        refusal = code;
        draw();
      },
    });
  };

  // ---- starting and ending

  /** Nothing of the conversation is heard any more; what was said stays drawn. */
  const letGo = () => {
    generation += 1;
    cards.hold();
    // What it asks while the page looks whether a command still runs is refused.
    turns.stop();
    turns.finish({ outcome: 'cancelled', stopReason: 'session_closed' });
    receipts.close();
    const events = eventsNow().map(cutShort);
    held?.close();
    held = null;
    cards.forget();
    echoes.clear();
    isStarting = false;
    isAskedToRest = false;
    unsentWhy = null;
    fetched = null;
    publish({ events, approvedOntologyWrite: null, reportedPlan: null });
  };

  const wantsLeft = (vaultRoot: string) => ({
    runtimeId: wishes.runtimeId, vaultRoot, opens: opens === 'as-the-screen-says' ? { session: wishes.resumeFirst } : opens,
  });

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
    unsentWhy = null;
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
    const [left] = await Promise.all([takeLeftBehind(windowLabel(), wantsLeft(vaultRoot)), tellAsking(), ending]);
    // One that still runs may be there: a second beside it would be nobody's to end.
    if (left.kind === 'refused') return fail(left.code);
    const { goesOn } = left;
    if (isStale()) return void (goesOn && endConversation(goesOn.conversation, 'nobody'));
    const runsOn = stillRuns();
    if (runsOn !== null) return fail(runsOn);
    if (goesOn) return attach(goesOn.conversation, goesOn);
    const offered = await offerStart(startInput({ ...wishes, vaultRoot }, { conversation, opens, hasLostItsMode }));
    if (offered.kind === 'refused') return fail(offered.code);
    if (isStale()) return;
    noteHeldHere(offered.conversation);
    const began = await offered.begin();
    if (isStale()) return void endConversation(offered.conversation, 'nobody');
    // The app holds the conversation of a program that did not start, and tells why.
    if (began.kind === 'refused' && began.code !== 'agent-program-failed') {
      if (began.code === null) void endAgent(offered.conversation, 'nobody', 'nothing', false);
      return fail(began.code ?? 'agent-start-unknown');
    }
    if (held === null) attach(offered.conversation);
  };

  const start = async () => {
    if (!wishes.vaultRoot || isDisposed || wishes.folderHeld || held || isStarting) return draw();
    await begin(null);
  };

  /** Every ending of the agent passes here, so one that nobody was `asked` about says what else it ended. */
  const endAgent = async (conversation: string, by: EndedBy, keeps: 'nothing' | 'what-was-said', running: boolean | null) => {
    leaving.set(conversation, AGENT_STILL_RUNS);
    const asked = endConversation(conversation, by, keeps);
    ending = Promise.all([ending, asked]);
    const ended = await asked;
    const isOver = ended.kind === 'done' || ended.code === 'conversation-gone';
    if (isOver) leaving.delete(conversation);
    else if (ended.code !== null && leaving.has(conversation)) leaving.set(conversation, ended.code);
    if (ended.kind === 'refused' && !isOver) reportWebviewError('unhandledrejection', new Error(`agent_end: ${ended.code ?? 'unknown'}`));
    if (running !== false) wishes.onWorkEnded?.(running === true);
  };

  /** `wasToldRunning`: the person knows already what else it ends. */
  const end = async (by: EndedBy, wasToldRunning = false) => {
    const mine = held?.conversation;
    const running = wasToldRunning || !mine ? false : leftRunning.ask();
    letGo();
    refusal = null;
    draw();
    const at = generation;
    const isRunning = await running;
    const others = [...leaving.keys()].filter((conversation) => conversation !== mine);
    await Promise.all([
      ...(mine ? [endAgent(mine, by, 'nothing', isRunning)] : []),
      ...others.map((conversation) => endAgent(conversation, by, 'nothing', false)),
    ]);
    if (generation !== at || isDisposed || stillRuns() === null) return;
    refusal = stillRuns();
    draw();
  };
  const stop = (asked = false) => end('person', asked);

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
    if (turns.current() || (held?.present?.view.cards.length ?? 0) > 0) return null;
    const now = held?.present?.view.session ?? (typeof opens === 'object' ? opens.session : null);
    if (now === session) return null;
    return leaveFor(session).then((isMine) => {
      if (isMine) draw();
    });
  };

  /** Ends the program alone: the conversation rests, and begins again with what was said. */
  const rest = async (running: boolean | null, by: EndedBy) => {
    if (!held) return;
    if (leftRunning.pid() === null) return void leaving.delete(held.conversation);
    isAskedToRest = true;
    draw();
    await endAgent(held.conversation, by, 'what-was-said', running);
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
    const running = asked ? false : leftRunning.ask();
    draw();
    const at = generation;
    await rest(await running, 'person');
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
    await chooseForAgent({ conversation: held.conversation, of });
    choosing -= 1;
  };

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
      void end('nobody');
    },
    start, stop, reopen, retry, switchSession, restOn, stopTurn,
    /** For a chat that nobody looks at. */
    restUnasked: (running: boolean | null) => rest(running, 'nobody'),
    leftRunning: leftRunning.ask,
    send: (text: string, shownAs?: string, author?: RequestAuthor, take?: () => boolean, giveBack?: () => void) =>
      turns.send(text, undefined, shownAs, author, take, giveBack),
    sendInvestigation: (text: string, guard: InvestigationSendGuard, shownAs?: string) => turns.send(text, guard, shownAs),
    chooseModel: (model: string) => choose({ kind: 'model', model }),
    chooseMode: (mode: string) => choose({ kind: 'mode', mode }),
    commandRuns: leftRunning.runs,
    wasToldRunning: leftRunning.wasTold,
    isAtRest: () => !turns.current() && (held?.present?.view.cards.length ?? 0) === 0,
  };
}
