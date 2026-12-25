import { isGuardedRuntime } from '@/features/acp-session';
import type { AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';

import { chatLaneOf, FEATURED_RUNTIME_IDS, RUNTIME_OF_CLIENT, type AgentClient, type ChatLane, type ChatReason } from './agent-paths';

/**
 * The chat tab's list: every registry agent, the ones a chat can open for split by whether they are
 * on this computer, each with the chat lane its detail draws. Pure; O(runtimes + clients).
 */
export interface ChatAgentEntry {
  /** The registry id: the key the chat, the doctor and the test ids share. */
  id: string;
  /** The name in this list of chats. Claude Code is the program; its maker lets a product call the agent in a menu "Claude". */
  label: string;
  runtime: AcpRuntimeStatus;
  client: AgentClient | null;
  lane: ChatLane;
  /** Whether this app opens a chat with it once it is installed and signed in. */
  chats: boolean;
}

export interface ChatAgentList {
  here: ChatAgentEntry[];
  available: ChatAgentEntry[];
  /** Agents no install or sign-in brings into a chat here. */
  notHere: ChatAgentEntry[];
}

/** Found on this computer: the program answers, though it may still need a sign-in or a runtime. */
const ON_THIS_COMPUTER: ReadonlySet<AcpRuntimeStatus['state']> = new Set([
  'ready',
  'login-needed',
  'login-unknown',
  'node-missing',
  'uvx-missing',
]);

/**
 * Counted as on this computer only when its program is: the detail's Program row reads `cliPath`,
 * so a runtime waiting on Node.js with no program found must not swell the count beside it.
 */
export function isHere(runtime: AcpRuntimeStatus): boolean {
  return ON_THIS_COMPUTER.has(runtime.state) && runtime.cliPath !== null;
}

/**
 * On this computer first, then the ones to install, then the ones this app cannot chat with; in each group the MCP targets' agents lead in their own
 * order, then the agents people ask for by name, then the registry's order.
 */
export function chatAgentListOf(
  runtimes: readonly AcpRuntimeStatus[],
  clients: readonly AgentClient[],
  loginChecked: boolean,
): ChatAgentList {
  const clientOf = new Map(clients.map((client) => [RUNTIME_OF_CLIENT[client.id], client]));
  const leading = [...clients.map((client) => RUNTIME_OF_CLIENT[client.id]), ...FEATURED_RUNTIME_IDS];
  const rankOf = (id: string) => {
    const rank = leading.indexOf(id);
    return rank === -1 ? leading.length : rank;
  };
  const entries = runtimes
    .map((runtime, order) => ({ runtime, order, rank: rankOf(runtime.id) }))
    .sort((left, right) => left.rank - right.rank || left.order - right.order)
    .map(({ runtime }): ChatAgentEntry => {
      const client = clientOf.get(runtime.id) ?? null;
      const chats = isGuardedRuntime(runtime.id, runtime.isolated);
      return {
        id: runtime.id,
        label: runtime.id === 'claude-acp' ? 'Claude' : client?.name ?? runtime.label,
        runtime,
        client,
        // Installing or signing in brings no chat here, so neither is offered as its next step.
        lane: chats ? chatLaneOf(runtime, loginChecked, client !== null) : { state: 'none', reason: client ? 'noInAppChat' : 'noInAppChatYet', action: null },
        chats,
      };
    });
  return {
    here: entries.filter((entry) => entry.chats && isHere(entry.runtime)),
    available: entries.filter((entry) => entry.chats && !isHere(entry.runtime)),
    notHere: entries.filter((entry) => !entry.chats),
  };
}

/** The selection that survives a new detection: the same agent, else the first on this computer, else the first. */
export function selectedEntryOf(list: ChatAgentList, selectedId: string | null): ChatAgentEntry | null {
  const all = [...list.here, ...list.available, ...list.notHere];
  return all.find((entry) => entry.id === selectedId) ?? all[0] ?? null;
}

export type StepKey = 'install' | 'signIn' | 'chat';
export type StepState = 'done' | 'current' | 'todo';

export interface ChatStep {
  key: StepKey;
  state: StepState;
  /** What stands at this step, in the lane's words; null where nothing needs saying. */
  note: ChatReason | 'found' | 'signedIn' | null;
}

/**
 * Install, sign in, chat: where this agent stands on the way to a chat in the app. Only a lane
 * that can open a chat has steps; one the app does not offer a chat for points to MCP instead.
 */
export function chatStepsOf(lane: ChatLane): ChatStep[] | null {
  const steps = (install: ChatStep['note'], signIn: ChatStep['note'], at: StepKey): ChatStep[] => {
    const order: StepKey[] = ['install', 'signIn', 'chat'];
    const reached = order.indexOf(at);
    const notes = { install, signIn, chat: null };
    return order.map((key, index) => ({
      key,
      state: index < reached ? 'done' : index === reached ? 'current' : 'todo',
      note: index <= reached ? notes[key] : null,
    }));
  };
  switch (lane.reason) {
    case 'ready':
      return steps('found', 'signedIn', 'chat');
    case 'loginUnconfirmed':
    case 'signIn':
    case 'checking':
      return steps('found', lane.reason, 'signIn');
    case 'install':
    case 'cantDetect':
    case 'needsNode':
    case 'needsUv':
    case 'detecting':
      return steps(lane.reason, null, 'install');
    case 'noInAppChat':
    case 'noInAppChatYet':
    case 'noAcp':
      return null;
  }
}

/** What the detail's next-step card says, one key per thing standing between the agent and a chat. */
export type NextStepKey =
  | 'chat'
  | 'loginUnconfirmed'
  | 'checking'
  | 'signInTerminal'
  | 'signInGuide'
  | 'installHere'
  | 'installGuide'
  | 'cantDetect'
  | 'needsNode'
  | 'needsUv'
  | 'detecting'
  | 'noChat';

/**
 * The one thing to do next. A sign-in splits three ways: the app signs in itself, the terminal
 * holds the sign-in and a known command repairs it, or only the agent's own guide can say how.
 */
export function nextStepOf(lane: ChatLane, signsInFromTerminal: boolean): NextStepKey {
  switch (lane.reason) {
    case 'ready':
      return 'chat';
    case 'signIn':
      return signsInFromTerminal ? 'signInTerminal' : 'signInGuide';
    case 'install':
      return lane.action === 'install' ? 'installHere' : 'installGuide';
    case 'loginUnconfirmed':
    case 'checking':
    case 'cantDetect':
    case 'needsNode':
    case 'needsUv':
    case 'detecting':
      return lane.reason;
    case 'noInAppChat':
    case 'noInAppChatYet':
    case 'noAcp':
      return 'noChat';
  }
}
