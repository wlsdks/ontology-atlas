import { wordsShownOf, type TalkTurnCompletion, type TalkTurnStart } from '@/features/agent-talk';
import { allUndone } from '@/features/agent-undo';
import { answerDraftKey, ownDraftKey, type AnswerOutcome, type AnswerPassage, type AnswerSubject, type DocumentAnswers } from '@/features/question-answer';
import { workRuns } from '@/features/work-run';
import { subscribeToUndoChanges, undoStands, type UndoChangedGroup } from '@/shared/lib/agent-undo';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { todayStamp } from '@/shared/lib/organization/today-stamp';
import { pollAgain, type CancelDelay } from '@/shared/lib/scheduling/delays';

import type { AgentTalkPanelProps, TalkTurnWork } from '../../ui/chat-panel/chat-panel-props';
import { turnToolEvents } from '../organization-turn/turn-tool-events';
import type { KeptPanel } from '../kept-panels';
import { conversationRequests } from './conversation-request';
import { folderAgents, leftCommandIn, type LeftCommand } from './folder-agents';
import type { QuestionAnswer } from './question-answer';
import { createStepLog, type AnswerStep } from './turn-steps';
import { groupsOfTurn, readTurnChanges, undoRecordClosed, undoTurnGroups, type TurnUndoStop } from './turn-undo';

export type AnswerTurnPhase = 'connecting' | 'writing' | 'asking' | 'stopping' | 'reading' | 'settled' | 'undone';

/** One person's answer on its way into its document, from the press to its result and its undo. */
export interface AnswerTurn {
  key: string;
  rootPath: string;
  slug: string;
  /** The question; for a correction, the concept's name. */
  statement: string;
  subject: AnswerSubject;
  /** The conversation's dock, and in it the agent's own conversation once the turn began. */
  keepKey: string;
  sessionId: string | null;
  /** The answer as the person typed it, for the field to take back and to stand beside the passage. */
  typed: string;
  agent: string;
  from: 'forYou' | 'unverified' | 'review';
  phase: AnswerTurnPhase;
  startedAt: number;
  endedAt: number | null;
  /** The `chatWaits` key of the permission request the turn stands on. */
  waitKey: string | null;
  /** Whether this turn's writes can be undone; null until the agent has started. */
  undoable: boolean | null;
  steps: readonly AnswerStep[];
  /** Null on a settled turn when its document could not be read. */
  outcome: AnswerOutcome | null;
  passage: AnswerPassage | null;
  /** The agent's closing words. */
  said: string | null;
  /** After a stop short, another press goes on with what is left. */
  undo: 'none' | 'ready' | 'running' | TurnUndoStop;
  /** The files, vault-relative, that this turn's undo groups hold; empty when there are none. */
  undoFiles: readonly string[];
}

/**
 * `gone`: the document was read and no longer asks the question. `unread`: it was not read, being
 * busy or missing; nothing started, and the same press may work later.
 */
export type AnswerSendResult = 'sent' | 'gone' | 'unread' | 'working' | 'stopped' | 'noAgent' | LeftCommand['work'];

export interface AnswerSend {
  /** `useUnverifiedConversation`'s answer: the one conversation both screens send through. */
  conversation: {
    route: string;
    dockProps: AgentTalkPanelProps & { keepKey: string };
    folder: { id: string; name: string };
  };
  slug: string;
  statement: string;
  typed: string;
  locale: string;
  from: AnswerTurn['from'];
  /** `correction` rewrites a description that no longer holds; it asks for no open question. `question` by default. */
  subject?: AnswerSubject;
  /** For a correction, the code its document cites. */
  cited?: readonly string[];
}

/** The part of the panel keeper a turn needs; `hold` parks a conversation no screen shows. */
export interface TurnKeeper {
  read: () => readonly KeptPanel[];
  subscribe: (listener: () => void) => () => void;
  hold: (key: string, props: AgentTalkPanelProps, withdraw: () => void) => void;
  release: (key: string) => void;
}

/** What the conversation's panel reports; one object per conversation, so a parked panel's stay the same. */
export type ConversationReports = Required<Pick<
  AgentTalkPanelProps,
  'onTurnStarted' | 'onOpeningRequestUnsent' | 'onTurnWorkChange' | 'onTerminalToolObservation' | 'onTurnEnded'
>>;

/** A question's one key in both screens: its draft's. */
export function answerTurnKey(rootPath: string, slug: string, statement: string): string {
  return answerDraftKey(rootPath, { slug, statement });
}

/** A document the app could not read right after the turn is tried again at these gaps. */
const READ_RETRY_MS = [1_000, 3_000] as const;
/** The panel connects once more by itself after a first failure, so the second is the last. */
const CONNECT_ATTEMPTS = 2;

/** The turn a conversation is on, from the press until its result is read. */
interface Running {
  key: string;
  keepKey: string;
  rootPath: string;
  text: string;
  nonce: number;
  runId: number;
  before: DocumentAnswers;
  steps: ReturnType<typeof createStepLog>;
  /** The agent's session once the turn began; null while the agent connects. */
  sessionId: string | null;
  failures: number;
  /** Its panel broke: the session then closes as if cancelled, which nobody asked for. */
  panelGone: boolean;
}

const live = (phase: AnswerTurnPhase) => phase !== 'settled' && phase !== 'undone';

/**
 * Answers a document's question through the folder's Unverified conversation, with no dock on
 * screen. It owns the request, the running turn, its result and its undo, so a screen may come and
 * go while the turn runs and both screens show the same state. The result is read from the
 * document after the turn; what the agent says of it is only quoted.
 */
export function createAnswerTurns(answers: QuestionAnswer, keeper: TurnKeeper) {
  let turns: ReadonlyMap<string, AnswerTurn> = new Map();
  const listeners = new Set<() => void>();
  /** By conversation. */
  const running = new Map<string, Running>();
  const reports = new Map<string, ConversationReports>();
  const brokenPanels = new Set<string>();
  /** The last request taken back: a panel that had already read it may still start it. */
  const withdrawn = new Map<string, string>();
  /** The conversation a person asked to see, by dock: it reopens there before the folder's latest. */
  const shownFirst = new Map<string, { readonly sessionId: string }>();
  const waitingStops = new Map<string, () => void>();
  /** The write groups of each settled turn, oldest first, and the conversation they belong to. */
  const written = new Map<string, { conversationId: string; groups: readonly string[] }>();
  const rereads = new Set<CancelDelay>();
  let unsubscribeUndo: (() => void) | null = null;

  const publish = (next: ReadonlyMap<string, AnswerTurn>) => {
    turns = next;
    listeners.forEach((listener) => listener());
  };
  const put = (turn: AnswerTurn) => publish(new Map(turns).set(turn.key, turn));
  const change = (key: string, next: Partial<AnswerTurn>) => {
    const turn = turns.get(key);
    if (turn) put({ ...turn, ...next });
  };
  const remove = (key: string) => {
    written.delete(key);
    if (!turns.has(key)) return;
    const next = new Map(turns);
    next.delete(key);
    publish(next);
  };
  const panelOf = (keepKey: string) => keeper.read().find((panel) => panel.key === keepKey);

  /** The run's card must not speak in the folder now open for a turn of the one that was left. */
  const quietAfterSwitch = (runId: number) => {
    const entry = workRuns.read().runs.get(`turn:${runId}`);
    if (entry?.kind === 'turn' && entry.run.switched) workRuns.closeRun(entry.key);
  };
  const finishRun = (turn: Running, end: Pick<TalkTurnCompletion, 'outcome'> & { completion?: TalkTurnCompletion }) => {
    workRuns.finishTurn(turn.runId, {
      outcome: end.outcome,
      events: end.completion ? turnToolEvents(end.completion) : [],
      vaultRoot: turn.rootPath,
    }, Date.now());
    quietAfterSwitch(turn.runId);
  };

  /** Presses the running turn's own Stop, or waits for the panel to hand it over. */
  const endPanelTurn = (keepKey: string) => {
    if (waitingStops.has(keepKey)) return;
    const press = () => {
      const panel = panelOf(keepKey);
      if (panel && !(panel.busy && panel.stop)) return false;
      waitingStops.get(keepKey)?.();
      waitingStops.delete(keepKey);
      panel?.stop?.();
      return true;
    };
    if (press()) return;
    waitingStops.set(keepKey, keeper.subscribe(press));
  };
  const forgetStop = (keepKey: string) => {
    waitingStops.get(keepKey)?.();
    waitingStops.delete(keepKey);
  };

  const dropRequest = (turn: Running) => {
    conversationRequests.drop(turn.rootPath, turn.nonce);
    keeper.release(turn.keepKey);
  };
  const connecting = (turn: Running) => running.get(turn.keepKey) === turn && turns.get(turn.key)?.phase === 'connecting';
  const cancelRunning = (turn: Running) => {
    if (!connecting(turn)) return;
    running.delete(turn.keepKey);
    withdrawn.set(turn.keepKey, turn.text);
    dropRequest(turn);
    finishRun(turn, { outcome: 'cancelled' });
    remove(turn.key);
  };

  /** Rejects or null alike: a document not read says nothing of the answer, least of all that it is lost. */
  const readOnce = async (rootPath: string, slug: string): Promise<DocumentAnswers | null> => {
    try {
      return await answers.read(rootPath, slug);
    } catch {
      return null;
    }
  };

  const readAfter = async (rootPath: string, slug: string): Promise<DocumentAnswers | null> => {
    for (const gap of READ_RETRY_MS) {
      const after = await readOnce(rootPath, slug);
      if (after) return after;
      await new Promise<void>((resolve) => {
        const cancel = pollAgain(() => {
          rereads.delete(cancel);
          resolve();
        }, gap);
        rereads.add(cancel);
      });
    }
    return readOnce(rootPath, slug);
  };

  const settle = async (turn: Running, ended: TalkTurnCompletion['outcome'], wrote: boolean, groups: readonly UndoChangedGroup[]) => {
    const current = turns.get(turn.key);
    if (!current) return;
    const after = await readAfter(turn.rootPath, current.slug);
    const result = after === null ? null : answers.outcome({
      before: turn.before, after, statement: current.statement, subject: current.subject, ended, wrote,
    });
    // The folder is this turn's until its document was read, so no later turn is in the result.
    if (running.get(turn.keepKey) !== turn) return;
    running.delete(turn.keepKey);
    if (groups.length > 0 && turn.sessionId !== null) {
      written.set(turn.key, { conversationId: turn.sessionId, groups: groups.map((group) => group.id) });
      unsubscribeUndo ??= subscribeToUndoChanges((moved) => void noteUndoneElsewhere(moved));
    }
    change(turn.key, {
      phase: 'settled', outcome: result?.outcome ?? null, passage: result?.passage ?? null, undo: written.has(turn.key) ? 'ready' : 'none',
      undoFiles: [...new Set(groups.flatMap((group) => group.files.map((file) => file.path)))],
    });
  };

  /** The conversation's own list of changes can undo the same groups; both screens then show it undone. */
  const noteUndoneElsewhere = async (conversationId: string) => {
    for (const [key, { conversationId: owner, groups }] of [...written]) {
      const turn = turns.get(key);
      if (owner !== conversationId || !turn || turn.phase !== 'settled' || turn.undo === 'running') continue;
      const changes = await readTurnChanges(turn.rootPath, conversationId);
      const now = turns.get(key);
      if (now?.phase === 'settled' && now.undo !== 'running' && allUndone(changes, groups)) {
        written.delete(key);
        change(key, { phase: 'undone', undo: 'none' });
      }
    }
  };

  /** The agent did not start: nothing was asked, and the document is read all the same. */
  const failToConnect = (turn: Running) => {
    dropRequest(turn);
    finishRun(turn, { outcome: 'failed' });
    change(turn.key, { phase: 'reading', endedAt: Date.now() });
    void settle(turn, 'failed', false, []);
  };

  const turnStarted = (keepKey: string, start: TalkTurnStart): ((completion: TalkTurnCompletion) => Promise<void>) | null => {
    brokenPanels.delete(keepKey);
    shownFirst.delete(keepKey);
    const turn = running.get(keepKey);
    if (start.vaultRoot !== null && turn?.text !== start.text) {
      const asked = conversationRequests.read(start.vaultRoot);
      if (asked?.text === start.text) conversationRequests.drop(start.vaultRoot, asked.nonce);
      else if (withdrawn.get(keepKey) === start.text) endPanelTurn(keepKey);
    }
    withdrawn.delete(keepKey);
    if (!turn || turn.sessionId !== null || turn.text !== start.text) return null;
    turn.sessionId = start.sessionId;
    conversationRequests.drop(turn.rootPath, turn.nonce);
    change(turn.key, { phase: 'writing', sessionId: start.sessionId });
    // Asked before the agent hears the request, so every group it leaves is absent from this answer.
    const before = readTurnChanges(turn.rootPath, start.sessionId);
    return async (ended) => {
      const completion: TalkTurnCompletion = turn.panelGone ? { ...ended, outcome: 'failed' } : ended;
      // First: the store announces its closed record a moment after this call.
      const closed = undoRecordClosed(start.sessionId, completion.events);
      forgetStop(keepKey);
      finishRun(turn, { outcome: completion.outcome, completion });
      const now = Date.now();
      turn.steps.end(now);
      const answer = completion.events.findLast((event) => event.kind === 'agent');
      const said = (answer && wordsShownOf(answer).trim()) || null;
      change(turn.key, { phase: 'reading', endedAt: now, waitKey: null, steps: turn.steps.read(), said });
      const entry = workRuns.read().runs.get(`turn:${turn.runId}`);
      const wroteByTools = entry?.kind === 'turn' && entry.run.written.length > 0;
      const groups = await closed ? groupsOfTurn(await before, await readTurnChanges(turn.rootPath, start.sessionId), wroteByTools) : null;
      change(turn.key, { undoable: groups !== null });
      await settle(turn, completion.outcome, groups === null ? wroteByTools : groups.length > 0, groups ?? []);
    };
  };

  /** `undoable` is known once the agent has done something: the snapshot is taken before it is asked. */
  const undoableNow = (turn: Running, agentActed: boolean): Partial<AnswerTurn> => {
    const known = turns.get(turn.key)?.undoable ?? null;
    return known === null && agentActed && turn.sessionId !== null ? { undoable: undoStands(turn.sessionId) } : {};
  };

  const reportsOf = (keepKey: string): ConversationReports => {
    const known = reports.get(keepKey);
    if (known) return known;
    const startedTurn = () => {
      const turn = running.get(keepKey);
      return turn && turn.sessionId !== null && turns.get(turn.key)?.endedAt === null ? turn : null;
    };
    const made: ConversationReports = {
      onTurnStarted: (start) => turnStarted(keepKey, start),
      onOpeningRequestUnsent: (nonce) => {
        const turn = running.get(keepKey);
        const root = panelOf(keepKey)?.props.vaultRoot;
        if (turn?.nonce === nonce) cancelRunning(turn);
        else if (root) conversationRequests.drop(root, nonce);
      },
      // The panel also reports null whenever its screen changes hands, so null says nothing.
      onTurnWorkChange: (work: TalkTurnWork | null) => {
        const turn = startedTurn();
        if (!turn || !work) return;
        const now = Date.now();
        workRuns.observeTurnWork(turn.runId, work, now);
        turn.steps.working(work, now);
        const stopping = work.stopping === true || turns.get(turn.key)?.phase === 'stopping';
        change(turn.key, {
          phase: stopping ? 'stopping' : work.asking ? 'asking' : 'writing',
          waitKey: !stopping && work.asking ? work.request?.waitKey ?? null : null,
          steps: turn.steps.read(),
          ...undoableNow(turn, work.label !== null || work.asking || work.kind === 'answering'),
        });
      },
      onTerminalToolObservation: (event) => {
        const turn = startedTurn();
        if (!turn) return;
        workRuns.observeTurnTool(turn.runId, event, turn.rootPath);
        turn.steps.toolEnded(event, Date.now());
        change(turn.key, { steps: turn.steps.read(), ...undoableNow(turn, true) });
      },
      onTurnEnded: ({ ended, panelGone = false }) => {
        if (ended !== 'failed') return;
        brokenPanels.add(keepKey);
        const turn = running.get(keepKey);
        if (!turn) return;
        turn.panelGone = panelGone;
        if (!connecting(turn)) return;
        turn.failures += 1;
        if (panelGone || turn.failures >= CONNECT_ATTEMPTS) failToConnect(turn);
      },
    };
    reports.set(keepKey, made);
    return made;
  };

  const sentFrom = (keepKey: string) => {
    const turn = running.get(keepKey);
    const from = turn && turns.get(turn.key)?.from;
    return from === 'forYou' ? DESTINATION_ADDRESS.forYou : from === 'review' ? DESTINATION_ADDRESS.changes : undefined;
  };

  const answering = (rootPath: string) => [...running.values()].some((turn) => turn.rootPath === rootPath);

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    read: () => turns,
    reportsOf,
    /** An answer holds this folder, from its press until its document was read: what is written there now joins its undo. */
    underWay: answering,

    /**
     * Sends one answer, or says why it sends nothing. The folder is looked at again after the
     * document was read, in the same step that takes it, so two presses never both start.
     */
    async send({ conversation, slug, statement, typed, locale, from, subject = 'question', cited }: AnswerSend): Promise<AnswerSendResult> {
      const { dockProps: { keepKey, ...props }, folder } = conversation;
      const { vaultRoot: rootPath, runtimeId } = props;
      if (conversation.route !== 'agent' || rootPath === null || !runtimeId) return 'noAgent';
      const blocked = () => {
        const agents = folderAgents(rootPath);
        if (agents !== 'free') return agents;
        return answering(rootPath) ? 'working' : leftCommandIn(rootPath, keepKey)?.work ?? 'free';
      };
      const first = blocked();
      if (first !== 'free') return first;
      const openRoot = workRuns.read().folderRoot;
      const before = await readOnce(rootPath, slug);
      if (!before) return 'unread';
      if (subject !== 'correction' && !before.questions.some((question) => question.statement === statement)) return 'gone';
      // Another folder was opened meanwhile: the question is no longer in front of the person.
      if (workRuns.read().folderRoot !== openRoot) return 'gone';
      const again = blocked();
      if (again !== 'free') return again;

      const key = subject === 'correction' ? ownDraftKey('correction', rootPath, slug) : answerTurnKey(rootPath, slug, statement);
      const text = answers.buildRequest({ slug, question: statement, subject, cited, answer: typed, today: todayStamp(), vaultRoot: rootPath, locale });
      const startedAt = Date.now();
      withdrawn.delete(keepKey);
      written.delete(key);
      const request = conversationRequests.ask(rootPath, text, typed, keepKey);
      const runId = workRuns.beginTurn({
        folder: folder.id, folderName: folder.name, owner: keepKey, runtimeId, agent: props.runtimeLabel, door: 'answer', request: '', startedAt, stop: null,
      });
      const turn: Running = {
        key, keepKey, rootPath, text, nonce: request.nonce, runId, before, steps: createStepLog(), sessionId: null,
        // A panel kept from a failed turn spends its own second attempt on this request at once.
        failures: panelOf(keepKey) && brokenPanels.has(keepKey) ? 1 : 0,
        panelGone: false,
      };
      running.set(keepKey, turn);
      put({
        key, rootPath, slug, statement, subject, keepKey, sessionId: null, typed, agent: props.runtimeLabel, from, phase: 'connecting', startedAt, endedAt: null, waitKey: null,
        undoable: null, steps: [], outcome: null, passage: null, said: null, undo: 'none', undoFiles: [],
      });
      workRuns.setTurnStop(runId, () => {
        if (connecting(turn)) {
          cancelRunning(turn);
          return;
        }
        quietAfterSwitch(runId);
        change(key, { phase: 'stopping', waitKey: null });
        endPanelTurn(keepKey);
      });
      keeper.hold(keepKey, { ...props, ...reportsOf(keepKey), sentFrom: sentFrom(keepKey), sessionEnabled: true, openingRequest: { text, shown: typed, nonce: request.nonce } }, () => cancelRunning(turn));
      return 'sent';
    },

    /** Has the turn's own conversation show in its dock, whichever of the folder's the dock holds or is the latest. */
    showConversation(key: string) {
      const turn = turns.get(key);
      if (!turn?.sessionId) return;
      shownFirst.set(turn.keepKey, { sessionId: turn.sessionId });
      listeners.forEach((listener) => listener());
    },
    /** Needs you or Review, while the conversation runs an answer sent there. */
    sentFrom,
    shownFirst: (keepKey: string) => shownFirst.get(keepKey) ?? null,

    /** Takes back an answer the agent has not started; one that started needs `stop`. */
    cancel(key: string) {
      for (const turn of running.values()) if (turn.key === key) cancelRunning(turn);
    },

    /** Ends the turn through its run, so the run's card and both screens agree. */
    stop(key: string) {
      for (const turn of running.values()) if (turn.key === key) workRuns.stopRun(`turn:${turn.runId}`);
    },

    async undo(key: string): Promise<void> {
      const turn = turns.get(key);
      const own = written.get(key);
      if (!turn || !own || turn.phase !== 'settled' || turn.undo === 'running') return;
      change(key, { undo: 'running' });
      const stopped = await undoTurnGroups(turn.rootPath, own.conversationId, own.groups, typeof turn.undo === 'object' && turn.undo.some);
      if (written.get(key) !== own) return;
      if (stopped) {
        change(key, { undo: stopped });
        return;
      }
      written.delete(key);
      change(key, { phase: 'undone', undo: 'none' });
    },

    /** Lets go of a result the person has seen; a turn still under way stays. */
    forget(key: string) {
      const turn = turns.get(key);
      if (turn && !live(turn.phase)) remove(key);
    },

    reset() {
      waitingStops.forEach((stop) => stop());
      waitingStops.clear();
      rereads.forEach((cancel) => cancel());
      rereads.clear();
      unsubscribeUndo?.();
      unsubscribeUndo = null;
      for (const map of [running, reports, withdrawn, written, shownFirst]) map.clear();
      brokenPanels.clear();
      publish(new Map());
    },
  };
}
