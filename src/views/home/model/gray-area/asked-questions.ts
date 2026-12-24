import type { RecordedAnalysis } from '@/shared/contract/vault';
import type { GrayAreaRun } from '@/features/gray-area';
import type { GrayAreaSnapshot } from '@/shared/lib/project-source/tauri-gray-area';
import type { AcpChatPanelProps } from '@/widgets/acp-chat-panel';

/** What a question was asked about, which its conversation and its saved answer are read against. */
export interface GrayAreaBasis {
  nonce: number;
  vaultPath: string;
  text: string;
  snapshot: GrayAreaSnapshot;
  projectUid: string;
  sourceRoot?: string;
  label?: string;
  /** The answer a request for the sentence to change rests on. */
  answer?: RecordedAnalysis;
}

export interface AskedQuestion {
  basis: GrayAreaBasis;
  finding: string;
  startedAt: number;
  state: GrayAreaRun['state'];
  /** False once the person closed the check: its conversation keeps the answer, the panel says nothing more of it. */
  shown: boolean;
  work: Parameters<NonNullable<AcpChatPanelProps['onTurnWorkChange']>>[0];
  /** The agent has the question: only then does an agent that fails end it. */
  began: boolean;
  /** Starts of the agent that failed before that. */
  failures: number;
  /** Held while the turn runs, on the map or away from it. */
  stop: (() => void) | null;
}

const questions = new Map<string, AskedQuestion>();
const listeners = new Set<() => void>();
/** Folders whose last conversation ended with its agent failing: the chat spends its one restart on the next question at once. */
const brokenFolders = new Set<string>();

/** The chat starts a failed agent once more for a question it holds, and then gives the question up. */
const STARTS = 2;

/**
 * The last question each folder's check asked. It lives outside the map, because its turn goes on
 * while the person is on another screen and reports there.
 */
export const askedQuestions = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  read: (vaultPath: string | null): AskedQuestion | null => (vaultPath === null ? null : questions.get(vaultPath) ?? null),
  ask(basis: GrayAreaBasis, finding: string) {
    questions.set(basis.vaultPath, { basis, finding, startedAt: Date.now(), state: 'running', shown: true, work: null, began: false, failures: brokenFolders.has(basis.vaultPath) ? 1 : 0, stop: null });
    for (const listener of listeners) listener();
  },
  /** Changes the question while it runs; a later turn of the same conversation is not the question's. */
  change(vaultPath: string, next: Partial<AskedQuestion>) {
    const now = questions.get(vaultPath);
    if (now?.state !== 'running') return;
    questions.set(vaultPath, { ...now, ...next });
    for (const listener of listeners) listener();
  },
  /** A turn began: the agent answers again, and has the question when the turn's text is the question's. */
  began(vaultPath: string, text: string) {
    brokenFolders.delete(vaultPath);
    if (questions.get(vaultPath)?.basis.text === text) askedQuestions.change(vaultPath, { began: true });
  },
  /** The agent failed. Before it had the question the chat starts it again, until it gives the question up. */
  failed(vaultPath: string, panelGone: boolean) {
    brokenFolders.add(vaultPath);
    const now = questions.get(vaultPath);
    if (!now) return;
    const failures = now.failures + 1;
    if (now.began) askedQuestions.change(vaultPath, { state: 'broken', stop: null });
    else askedQuestions.change(vaultPath, panelGone || failures >= STARTS ? { state: 'refused', stop: null } : { failures });
  },
  /** The person closed the check. A question under way stays, and is there when they open it again. */
  putAway(vaultPath: string) {
    const now = questions.get(vaultPath);
    if (!now?.shown || now.state === 'running') return;
    questions.set(vaultPath, { ...now, shown: false });
    for (const listener of listeners) listener();
  },
};
