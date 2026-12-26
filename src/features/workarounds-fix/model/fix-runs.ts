import { createChatDraftStore, forgetChatDraft } from '@/shared/lib/agent-chat/chat-drafts';
import { parseNativeError } from '@/shared/lib/desktop-shell/native-error';
import { failureCodeOf } from '@/shared/lib/failures/failure-code';
import { isSettingsRefusal } from '@/shared/lib/git/settings-refusal';
import {
  judgeWorkaroundFix,
  prepareWorkaroundFixCheck,
  startWorkaroundFix,
  workaroundFixTaskAgain,
  type FixVerdict,
  type PlaceId,
  type WorkaroundShape,
} from '@/shared/lib/workarounds';

import { checkLineOf } from './check-line';
import { plainLine } from './plain-line';
import type { FixDeletions } from './fix-deletions';

const FIX_CONVERSATION = 'fix:';
/** Whether a kept conversation is a fix's or its check's, by its key. */
export const isFixConversation = (key: string | null): boolean => key?.startsWith(FIX_CONVERSATION) === true;

/** Which conversation of a fix: the one that fixes, or the fresh one that runs its steps. */
export type FixStage = 'fixing' | 'checking';

/** A conversation the agent dock runs for a fix: where it starts and what Atlas sends it next. */
export interface FixConversation {
  fixId: string;
  stage: FixStage;
  /**
   * Its name, which is the panel's keep key and request scope and comes with all the panel tells: a
   * fix keeps one fixing conversation, and each check has its own.
   */
  key: string;
  /** The fix's worktree for fixing, the base's worktree for checking. */
  cwd: string;
  request: { text: string; nonce: number; scopeKey: string } | null;
  /** A check whose step the fix has left: nothing starts for it, and what it still tells changes nothing. */
  isOver?: true;
}

/** One fix while this app session runs it: the fields the lens shows (`FixRunView`) and its conversations. */
export interface FixRun {
  placeId: PlaceId;
  shape: WorkaroundShape;
  phase: 'working' | 'checking' | 'result' | 'stopped' | 'startFailed';
  agent: string;
  /** The fix's id; empty when the worktree was never made. */
  branch: string;
  startedAt: number;
  check?: string;
  /** Settings paths the fix's commit left out, once its check is prepared. */
  leftOut?: readonly string[];
  reason?: string;
  verdict?: FixVerdict;
  /** The last press to send it back found no task to give a new conversation. */
  isTaskLost?: boolean;
  conversations: Partial<Record<FixStage, FixConversation>>;
}

/** What a person can do about a fix that is not committed, by Rust's `<why>`; any other is `notCommitted`. */
const NOT_COMMITTED: Readonly<Record<string, 'notCommittedFiltered' | 'notCommittedNoIdentity' | undefined>> = {
  filtered: 'notCommittedFiltered',
  'no-identity': 'notCommittedNoIdentity',
};

/** Why the check did not run: a gone worktree; a fix Atlas would not commit (`fix-not-committed:<why>:<path>`); another change under way; or anything else. */
function checkFailed(error: unknown): FixVerdict {
  const code = failureCodeOf(error);
  if (code === 'worktree-gone') return { kind: 'worktreeGone' };
  if (code === 'act-busy') return { kind: 'notRun', reason: 'busy' };
  if (typeof error === 'string' && error.startsWith('fix-not-committed:')) {
    return { kind: 'notRun', reason: NOT_COMMITTED[error.split(':')[1]] ?? 'notCommitted' };
  }
  return { kind: 'notRun', reason: 'failedToRun' };
}

/** How a conversation's turn ended, as the agent dock tells it. */
export interface FixTurnEnd {
  ended: 'answered' | 'stopped' | 'failed';
  agentText: string;
}

/** A fix as Git lists it: enough to go on with one that this session did not start. */
export interface ListedFix {
  placeId: PlaceId;
  shape: WorkaroundShape;
  agent: string;
  worktree: string;
  vaultRoot: string;
}

interface FixRunsState {
  runs: readonly FixRun[];
  /** The conversation the dock seats, or null for the map's own. Only a press changes it, or the fix's end. */
  shown: { fixId: string; stage: FixStage } | null;
  /** A press asked for `shown` and no map has opened its dock for it yet. */
  opensDock: boolean;
}

/** Where a conversation Atlas briefs goes: into the dock, as a press asks, or beside it, out of sight. */
type Seat = 'dock' | 'outOfSight';

type Listener = () => void;

/**
 * The fixes this app session runs, kept outside any screen: a fix's conversations keep running in the
 * dock's kept panels while the person leaves the map, and its result must still land. Git lists
 * every fix again after a restart (`workarounds_fix_list`); these runs are only what Git cannot say.
 */
export interface FixRunsStore {
  read: () => FixRunsState;
  subscribe: (listener: Listener) => () => void;
  start: (vaultRoot: string, placeId: PlaceId, shape: WorkaroundShape, agent: string) => Promise<void>;
  /** The dock tells that a turn began in a fix conversation, whoever wrote its words. */
  turnStarted: (key: string) => void;
  /** The dock tells how a fix conversation's turn ended. */
  turnEnded: (key: string, end: FixTurnEnd) => void;
  /** The dock tells the Stop of a fix conversation's running turn, or null once none runs. */
  stopChanged: (key: string, stop: (() => void) | null) => void;
  requestSent: (key: string, nonce: number) => void;
  /** A fix without a conversation of this session begins a new one, which is told the whole task first. */
  sendBack: (fixId: string, sentence: string, fix?: ListedFix) => void;
  /** Ends what runs of the fix; with no turn to stop, what waits to be sent never is. */
  stop: (fixId: string) => void;
  checkAgain: (fixId: string, fix?: ListedFix) => void;
  /** Seats the check while it runs, else the fixing conversation; a check that ended has no folder left to open it in. */
  show: (fixId: string) => void;
  hide: () => void;
  /** The map went, and with it the conversation of a check that ended. */
  mapLeft: () => void;
  /** The map opened its dock for the press that asked. */
  dockOpened: () => void;
  /** Forgets a fix whose worktree is gone. */
  forget: (fixId: string) => void;
}

/** The Rust commands a fix run calls; a test hands its own. */
export interface FixBridge {
  startWorkaroundFix: typeof startWorkaroundFix;
  prepareWorkaroundFixCheck: typeof prepareWorkaroundFixCheck;
  judgeWorkaroundFix: typeof judgeWorkaroundFix;
  workaroundFixTaskAgain: typeof workaroundFixTaskAgain;
}

const RUST_BRIDGE: FixBridge = { startWorkaroundFix, prepareWorkaroundFixCheck, judgeWorkaroundFix, workaroundFixTaskAgain };

const STAGES = ['fixing', 'checking'] as const;

export function createFixRunsStore({
  onFixesChanged,
  deletions,
  now = Date.now,
  bridge = RUST_BRIDGE,
}: {
  /** Git's list of fixes changed: a worktree was made or removed, or Rust holds a new verdict. */
  onFixesChanged: () => void;
  deletions: Pick<FixDeletions, 'deleteIfEmpty' | 'dismiss'>;
  now?: () => number;
  bridge?: FixBridge;
}): FixRunsStore {
  let state: FixRunsState = { runs: [], shown: null, opensDock: false };
  const listeners = new Set<Listener>();
  const stops = new Map<string, () => void>();
  /** By conversation: the request its panel said it sent, whose turn has not begun to show a Stop. */
  const begun = new Set<string>();
  /** By conversation: a request withdrawn while its panel may already be sending it. */
  const withdrawn = new Map<string, number>();
  /** Conversations whose next turn is one that was already stopped. */
  const endsAtOnce = new Set<string>();
  /** Conversations whose running turn was stopped for a step the fix has left: its end says nothing of the next. */
  const endsUnheard = new Set<string>();
  /** The step a fix is at: a late answer of one that was stopped or begun again changes nothing. */
  const steps = new Map<string, number>();
  let nonce = 0;

  const publish = (next: FixRunsState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };
  const runOf = (fixId: string) => state.runs.find((run) => run.branch === fixId) ?? null;
  /** The conversation a panel speaks for; null once another took its place, or its fix was forgotten. */
  const conversationOf = (key: string) =>
    state.runs.flatMap(({ conversations }) => STAGES.flatMap((stage) => conversations[stage] ?? [])).find((held) => held.key === key) ?? null;
  const update = (fixId: string, change: (run: FixRun) => FixRun) =>
    publish({ ...state, runs: state.runs.map((run) => (run.branch === fixId ? change(run) : run)) });
  const forgetConversation = (key: string) => {
    stops.delete(key);
    begun.delete(key);
    withdrawn.delete(key);
    endsAtOnce.delete(key);
    endsUnheard.delete(key);
    forgetChatDraft(key);
  };
  /** A conversation runs only once the map has mounted it, in its dock or out of sight. */
  const send = (fixId: string, stage: FixStage, cwd: string, text: string, seat: Seat) => {
    nonce += 1;
    const sent = now() * 1000 + nonce;
    const key = stage === 'fixing' ? `${FIX_CONVERSATION}fixing:${fixId}` : `${FIX_CONVERSATION}checking:${fixId}:${sent}`;
    const conversation: FixConversation = { fixId, stage, key, cwd, request: { text, nonce: sent, scopeKey: key } };
    const before = runOf(fixId)?.conversations[stage];
    if (before && before.key !== key) {
      createChatDraftStore(key).write(createChatDraftStore(before.key).read());
      forgetConversation(before.key);
    }
    publish({
      ...state,
      runs: state.runs.map((run) => (run.branch === fixId ? { ...run, conversations: { ...run.conversations, [stage]: conversation } } : run)),
      ...(seat === 'dock' ? { shown: { fixId, stage }, opensDock: true } : {}),
    });
  };
  const result = (fixId: string, verdict: FixVerdict) => {
    update(fixId, (run) => ({ ...run, phase: 'result', verdict }));
    onFixesChanged();
  };
  const nextStep = (fixId: string) => {
    const step = (steps.get(fixId) ?? 0) + 1;
    steps.set(fixId, step);
    return () => steps.get(fixId) === step && runOf(fixId) !== null;
  };
  const judge = (fixId: string, line: string | null) => {
    const isCurrent = nextStep(fixId);
    const land = (verdict: FixVerdict) => {
      if (isCurrent()) result(fixId, verdict);
    };
    bridge.judgeWorkaroundFix(fixId, line).then(land, (error: unknown) => land(checkFailed(error)));
  };
  /** The run of a fix; of one this session did not start, once `fix` says what it is. */
  const takeUp = (fixId: string, fix: ListedFix | undefined) => {
    if (!runOf(fixId) && fix) {
      const { placeId, shape, agent } = fix;
      publish({ ...state, runs: [...state.runs, { placeId, shape, agent, phase: 'checking', branch: fixId, startedAt: now(), conversations: {} }] });
    }
    return runOf(fixId);
  };
  const forgetTurns = (fixId: string) => {
    const conversations = runOf(fixId)?.conversations ?? {};
    for (const stage of STAGES) if (conversations[stage]) forgetConversation(conversations[stage].key);
    steps.delete(fixId);
  };
  /** Ends a conversation that has no turn to stop: what waits in it is taken back. */
  const withdraw = ({ fixId, stage, key, request }: FixConversation) => {
    if (begun.delete(key)) endsAtOnce.add(key);
    if (!request) return;
    withdrawn.set(key, request.nonce);
    clearRequest(fixId, stage);
  };
  const stopUnheard = (key: string, stop: () => void) => {
    endsUnheard.add(key);
    stop();
  };
  const clearRequest = (fixId: string, stage: FixStage) =>
    update(fixId, (run) => {
      const conversation = run.conversations[stage];
      return conversation ? { ...run, conversations: { ...run.conversations, [stage]: { ...conversation, request: null } } } : run;
    });

  const beginCheck = (fixId: string, seat: Seat) => {
    deletions.dismiss(fixId);
    update(fixId, ({ conversations: { checking, ...others }, ...run }) => ({
      ...run,
      phase: 'checking',
      verdict: undefined,
      isTaskLost: undefined,
      leftOut: undefined,
      conversations: checking ? { ...others, checking: { ...checking, isOver: true } } : others,
    }));
    const isCurrent = nextStep(fixId);
    bridge.prepareWorkaroundFixCheck(fixId).then(
      (prepared) => {
        if (!isCurrent()) return;
        if (prepared.leftOut.length > 0) update(fixId, (run) => ({ ...run, leftOut: prepared.leftOut }));
        if (prepared.checkFiles.length === 0) {
          judge(fixId, null);
          return;
        }
        update(fixId, (run) => ({ ...run, check: prepared.checkFiles.join(', ') }));
        send(fixId, 'checking', prepared.baseWorktree, prepared.brief, seat);
      },
      (error: unknown) => {
        if (isCurrent()) result(fixId, checkFailed(error));
      },
    );
  };

  const hide = () => {
    if (state.shown) publish({ ...state, shown: null, opensDock: false });
  };

  return {
    read: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async start(vaultRoot, placeId, shape, agent) {
      /** Read at each publish: another start, or a run going on, changes them meanwhile. */
      const others = () => state.runs.filter((run) => run.placeId !== placeId || run.phase !== 'startFailed');
      try {
        const started = await bridge.startWorkaroundFix(vaultRoot, placeId, shape);
        // A deleted fix's name can be taken again.
        deletions.dismiss(started.fixId);
        forgetTurns(started.fixId);
        const run: FixRun = { placeId, shape, phase: 'working', agent, branch: started.fixId, startedAt: now(), conversations: {} };
        publish({ ...state, runs: [...others().filter((other) => other.branch !== started.fixId), run] });
        send(started.fixId, 'fixing', started.worktree, started.brief, 'dock');
      } catch (error) {
        // Another fix of this place already runs: Git lists it, and the lens says so.
        const code = failureCodeOf(error);
        // These have a sentence of their own, and one names the files, which the lens says with it.
        const refused = parseNativeError(error);
        const reason = isSettingsRefusal(refused.code) ? refused.raw : (code ?? 'worktree-failed');
        const failed: FixRun[] =
          code === 'already-running' ? [] : [{ placeId, shape, phase: 'startFailed', agent, branch: '', startedAt: now(), reason, conversations: {} }];
        publish({ ...state, runs: [...others(), ...failed] });
      }
      onFixesChanged();
    },
    turnStarted(key) {
      const conversation = conversationOf(key);
      if (conversation?.stage !== 'fixing') return;
      const { fixId } = conversation;
      const run = runOf(fixId);
      if (!run || run.phase === 'working') return;
      // The person writes to the agent themselves, so what is being checked, or was judged, changes again.
      const check = run.conversations.checking;
      if (run.phase === 'checking' && check && !check.isOver) {
        const stop = stops.get(check.key);
        if (stop) stopUnheard(check.key, stop);
        else withdraw(check);
      }
      deletions.dismiss(fixId);
      nextStep(fixId);
      update(fixId, (current) => ({ ...current, phase: 'working', verdict: undefined, isTaskLost: undefined, startedAt: now() }));
    },
    turnEnded(key, end) {
      const conversation = conversationOf(key);
      const run = conversation && runOf(conversation.fixId);
      if (!run) return;
      const { fixId, stage, isOver } = conversation;
      begun.delete(key);
      // The end of a turn that was stopped before it began: a later step has the fix by now.
      if (endsAtOnce.delete(key) || (endsUnheard.delete(key) && end.ended === 'stopped')) return;
      // An agent also fails outside any turn, as when its conversation is opened again: that ends no step.
      if (isOver || run.phase !== (stage === 'fixing' ? 'working' : 'checking')) return;
      if (stage === 'checking') {
        if (end.ended === 'answered') {
          judge(fixId, checkLineOf(end.agentText));
          return;
        }
        // The panel tries a failed start once more, and would run a brief the lens says did not run.
        withdraw(conversation);
        result(fixId, { kind: 'notRun', reason: end.ended === 'failed' ? 'failedToRun' : 'noReport' });
        return;
      }
      if (end.ended === 'answered') {
        beginCheck(fixId, 'outOfSight');
        return;
      }
      if (end.ended === 'failed' && conversation.request) {
        // The agent never took the brief, so the worktree should hold nothing and go with the run.
        update(fixId, (current) => ({ ...current, phase: 'startFailed', reason: 'agent-exited' }));
        void deletions.deleteIfEmpty(fixId);
        return;
      }
      update(fixId, (current) => ({ ...current, phase: 'stopped' }));
    },
    stopChanged(key, stop) {
      if (!stop) {
        stops.delete(key);
        return;
      }
      stops.set(key, stop);
      begun.delete(key);
      if (endsAtOnce.delete(key)) stopUnheard(key, stop);
    },
    requestSent(key, sent) {
      if (withdrawn.get(key) === sent) {
        withdrawn.delete(key);
        const stop = stops.get(key);
        if (stop) stopUnheard(key, stop);
        else endsAtOnce.add(key);
        return;
      }
      const conversation = conversationOf(key);
      if (conversation?.request?.nonce !== sent) return;
      if (!stops.has(key)) begun.add(key);
      clearRequest(conversation.fixId, conversation.stage);
    },
    sendBack(fixId, sentence, fix) {
      const taken = takeUp(fixId, fix);
      const held = taken?.conversations.fixing;
      if (!taken || (!held && !fix)) return;
      deletions.dismiss(fixId);
      const isCurrent = nextStep(fixId);
      const reason = plainLine(sentence);
      update(fixId, (run) => ({ ...run, phase: 'working', verdict: undefined, isTaskLost: undefined, startedAt: now() }));
      if (held) {
        send(fixId, 'fixing', held.cwd, reason, 'dock');
        return;
      }
      if (!fix) return;
      void bridge.workaroundFixTaskAgain(fix.vaultRoot, fixId).then((reply) => {
        if (!isCurrent()) return;
        if (reply.kind === 'ok' && reply.value) send(fixId, 'fixing', fix.worktree, `${reply.value}\n${reason}`, 'dock');
        else update(fixId, (run) => ({ ...run, phase: 'result', verdict: taken.verdict, isTaskLost: true }));
      });
    },
    stop(fixId) {
      const run = runOf(fixId);
      if (run?.phase !== 'working' && run?.phase !== 'checking') return;
      const stage: FixStage = run.phase === 'working' ? 'fixing' : 'checking';
      const conversation = run.conversations[stage];
      if (conversation && !conversation.isOver) {
        const stop = stops.get(conversation.key);
        if (stop) {
          stop();
          return;
        }
        withdraw(conversation);
      }
      nextStep(fixId);
      if (stage === 'fixing') {
        update(fixId, (run) => ({ ...run, phase: 'stopped' }));
        return;
      }
      result(fixId, { kind: 'notRun', reason: 'noReport' });
    },
    checkAgain(fixId, fix) {
      if (takeUp(fixId, fix)) beginCheck(fixId, 'dock');
    },
    show(fixId) {
      const run = runOf(fixId);
      if (!run) return;
      const { fixing, checking } = run.conversations;
      const stage = run.phase === 'checking' && checking && !checking.isOver ? 'checking' : fixing && 'fixing';
      if (stage) publish({ ...state, shown: { fixId, stage }, opensDock: true });
    },
    hide,
    mapLeft() {
      if (state.shown?.stage === 'checking' && runOf(state.shown.fixId)?.phase !== 'checking') hide();
    },
    dockOpened() {
      if (state.opensDock) publish({ ...state, opensDock: false });
    },
    forget(fixId) {
      forgetTurns(fixId);
      const isShown = state.shown?.fixId === fixId;
      publish({ runs: state.runs.filter((run) => run.branch !== fixId), shown: isShown ? null : state.shown, opensDock: state.opensDock && !isShown });
    },
  };
}
