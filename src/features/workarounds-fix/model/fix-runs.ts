import { parseNativeError } from '@/shared/lib/desktop-shell/native-error';
import { failureCodeOf } from '@/shared/lib/failures/failure-code';
import { isSettingsRefusal } from '@/shared/lib/git/settings-refusal';
import {
  judgeWorkaroundFix,
  prepareWorkaroundFixCheck,
  startWorkaroundFix,
  type FixVerdict,
  type PlaceId,
  type WorkaroundShape,
} from '@/shared/lib/workarounds';

import { checkLineOf } from './check-line';
import type { FixDeletions } from './fix-deletions';

/** Which conversation of a fix: the one that fixes, or the fresh one that runs its checks. */
export type FixStage = 'fixing' | 'checking';

/** A conversation the agent dock runs for a fix: where it starts and what Atlas sends it next. */
export interface FixConversation {
  fixId: string;
  stage: FixStage;
  /** The panel's keep key and request scope: one per fix and stage, so each stays its own session. */
  key: string;
  /** The fix's worktree for fixing, the base's worktree for checking. */
  cwd: string;
  request: { text: string; nonce: number; scopeKey: string } | null;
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

interface FixRunsState {
  runs: readonly FixRun[];
  /** The conversation the dock seats, or null for the map's own. */
  shown: { fixId: string; stage: FixStage } | null;
}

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
  /** The dock tells how a fix conversation's turn ended. */
  turnEnded: (fixId: string, stage: FixStage, end: FixTurnEnd) => void;
  /** The dock tells the Stop of a fix conversation's running turn, or null once none runs. */
  stopChanged: (fixId: string, stage: FixStage, stop: (() => void) | null) => void;
  requestSent: (fixId: string, stage: FixStage, nonce: number) => void;
  sendBack: (fixId: string, sentence: string) => void;
  stop: (fixId: string) => void;
  /** Runs the checks again; a fix listed from Git, with no run in this session, takes `fix` to start one. */
  checkAgain: (fixId: string, fix?: { placeId: PlaceId; shape: WorkaroundShape; agent: string }) => void;
  show: (fixId: string) => void;
  hide: () => void;
  /** Forgets a fix whose worktree is gone. */
  forget: (fixId: string) => void;
}

/** The Rust commands a fix run calls; a test hands its own. */
export interface FixBridge {
  startWorkaroundFix: typeof startWorkaroundFix;
  prepareWorkaroundFixCheck: typeof prepareWorkaroundFixCheck;
  judgeWorkaroundFix: typeof judgeWorkaroundFix;
}

const RUST_BRIDGE: FixBridge = { startWorkaroundFix, prepareWorkaroundFixCheck, judgeWorkaroundFix };

const conversationKey = (fixId: string, stage: FixStage) => `fix:${stage}:${fixId}`;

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
  let state: FixRunsState = { runs: [], shown: null };
  const listeners = new Set<Listener>();
  const stops = new Map<string, () => void>();
  let nonce = 0;

  const publish = (next: FixRunsState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };
  const runOf = (fixId: string) => state.runs.find((run) => run.branch === fixId) ?? null;
  const update = (fixId: string, change: (run: FixRun) => FixRun) =>
    publish({ ...state, runs: state.runs.map((run) => (run.branch === fixId ? change(run) : run)) });
  /** Seats the conversation in the dock: a conversation runs only once the dock has mounted it. */
  const send = (fixId: string, stage: FixStage, cwd: string, text: string) => {
    const key = conversationKey(fixId, stage);
    nonce += 1;
    const conversation: FixConversation = { fixId, stage, key, cwd, request: { text, nonce: now() * 1000 + nonce, scopeKey: key } };
    publish({
      runs: state.runs.map((run) => (run.branch === fixId ? { ...run, conversations: { ...run.conversations, [stage]: conversation } } : run)),
      shown: { fixId, stage },
    });
  };
  const result = (fixId: string, verdict: FixVerdict) => {
    update(fixId, (run) => ({ ...run, phase: 'result', verdict }));
    onFixesChanged();
  };
  const judge = (fixId: string, line: string | null) => {
    bridge.judgeWorkaroundFix(fixId, line).then(
      (verdict) => result(fixId, verdict),
      (error: unknown) => result(fixId, checkFailed(error)),
    );
  };

  const beginCheck = (fixId: string) => {
    deletions.dismiss(fixId);
    update(fixId, (run) => ({ ...run, phase: 'checking', verdict: undefined, leftOut: undefined }));
    bridge.prepareWorkaroundFixCheck(fixId).then(
      (prepared) => {
        if (prepared.leftOut.length > 0) update(fixId, (run) => ({ ...run, leftOut: prepared.leftOut }));
        if (prepared.checkFiles.length === 0) {
          judge(fixId, null);
          return;
        }
        update(fixId, (run) => ({ ...run, check: prepared.checkFiles.join(', ') }));
        send(fixId, 'checking', prepared.baseWorktree, prepared.brief);
      },
      (error: unknown) => result(fixId, checkFailed(error)),
    );
  };

  return {
    read: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async start(vaultRoot, placeId, shape, agent) {
      const others = state.runs.filter((run) => run.placeId !== placeId || run.phase !== 'startFailed');
      try {
        const started = await bridge.startWorkaroundFix(vaultRoot, placeId, shape);
        // A deleted fix's name can be taken again.
        deletions.dismiss(started.fixId);
        const run: FixRun = { placeId, shape, phase: 'working', agent, branch: started.fixId, startedAt: now(), conversations: {} };
        publish({ ...state, runs: [...others.filter((other) => other.branch !== started.fixId), run] });
        send(started.fixId, 'fixing', started.worktree, started.brief);
      } catch (error) {
        // Another fix of this place already runs: Git lists it, and the lens says so.
        const code = failureCodeOf(error);
        // These have a sentence of their own, and one names the files, which the lens says with it.
        const refused = parseNativeError(error);
        const reason = isSettingsRefusal(refused.code) ? refused.raw : (code ?? 'worktree-failed');
        const failed: FixRun[] =
          code === 'already-running' ? [] : [{ placeId, shape, phase: 'startFailed', agent, branch: '', startedAt: now(), reason, conversations: {} }];
        publish({ ...state, runs: [...others, ...failed] });
      }
      onFixesChanged();
    },
    turnEnded(fixId, stage, end) {
      const run = runOf(fixId);
      if (!run) return;
      if (stage === 'checking') {
        if (end.ended === 'answered') judge(fixId, checkLineOf(end.agentText));
        else result(fixId, { kind: 'notRun', reason: end.ended === 'failed' ? 'failedToRun' : 'noReport' });
        return;
      }
      if (end.ended === 'answered') {
        beginCheck(fixId);
        return;
      }
      if (end.ended === 'failed' && run.phase === 'working' && run.conversations.fixing?.request) {
        // The agent never took the brief, so the worktree should hold nothing and go with the run.
        update(fixId, (current) => ({ ...current, phase: 'startFailed', reason: 'agent-exited' }));
        void deletions.deleteIfEmpty(fixId);
        return;
      }
      update(fixId, (current) => ({ ...current, phase: 'stopped' }));
    },
    stopChanged(fixId, stage, stop) {
      const key = conversationKey(fixId, stage);
      if (stop) stops.set(key, stop);
      else stops.delete(key);
    },
    requestSent(fixId, stage, sent) {
      const run = runOf(fixId);
      const conversation = run?.conversations[stage];
      if (!conversation || conversation.request?.nonce !== sent) return;
      update(fixId, (current) => ({ ...current, conversations: { ...current.conversations, [stage]: { ...conversation, request: null } } }));
    },
    sendBack(fixId, sentence) {
      const conversation = runOf(fixId)?.conversations.fixing;
      if (!conversation) return;
      deletions.dismiss(fixId);
      update(fixId, (run) => ({ ...run, phase: 'working', verdict: undefined, startedAt: now() }));
      send(fixId, 'fixing', conversation.cwd, sentence);
    },
    stop(fixId) {
      stops.get(conversationKey(fixId, 'fixing'))?.();
      stops.get(conversationKey(fixId, 'checking'))?.();
    },
    checkAgain(fixId, fix) {
      if (!runOf(fixId)) {
        if (!fix) return;
        publish({ ...state, runs: [...state.runs, { ...fix, phase: 'checking', branch: fixId, startedAt: now(), conversations: {} }] });
      }
      beginCheck(fixId);
    },
    show(fixId) {
      const run = runOf(fixId);
      if (!run) return;
      const stage: FixStage = run.phase === 'checking' && run.conversations.checking ? 'checking' : 'fixing';
      if (run.conversations[stage]) publish({ ...state, shown: { fixId, stage } });
    },
    hide() {
      if (state.shown) publish({ ...state, shown: null });
    },
    forget(fixId) {
      stops.delete(conversationKey(fixId, 'fixing'));
      stops.delete(conversationKey(fixId, 'checking'));
      publish({ runs: state.runs.filter((run) => run.branch !== fixId), shown: state.shown?.fixId === fixId ? null : state.shown });
    },
  };
}
