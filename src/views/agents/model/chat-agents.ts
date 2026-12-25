import { isGuardedRuntime } from '@/features/acp-session';
import type { AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';

import { chatLaneOf, FEATURED_RUNTIME_IDS, RUNTIME_OF_CLIENT, type AgentClient, type ChatLane } from './agent-paths';

/**
 * The chat tab's list: every registry agent, the ones a chat can open for first,
 * each with the chat lane its detail draws. Pure; O(runtimes + clients).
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
  /** Agents a chat can open for: the ones on this computer, then the ones to install. */
  chats: ChatAgentEntry[];
  /** Agents no install or sign-in brings into a chat here. */
  others: ChatAgentEntry[];
}

/** Found on this computer: the program answers, though it may still need a sign-in or a runtime. */
const ON_THIS_COMPUTER: ReadonlySet<AcpRuntimeStatus['state']> = new Set([
  'ready',
  'login-needed',
  'login-unknown',
  'node-missing',
  'uvx-missing',
]);

/** On this computer only when its program is: the detail's Program row reads `cliPath`. */
function isHere(runtime: AcpRuntimeStatus): boolean {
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
    chats: [
      ...entries.filter((entry) => entry.chats && isHere(entry.runtime)),
      ...entries.filter((entry) => entry.chats && !isHere(entry.runtime)),
    ],
    others: entries.filter((entry) => !entry.chats),
  };
}

/** The selection that survives a new detection: the same agent, else the first on this computer, else the first. */
export function selectedEntryOf(list: ChatAgentList, selectedId: string | null): ChatAgentEntry | null {
  const all = [...list.chats, ...list.others];
  return all.find((entry) => entry.id === selectedId) ?? all[0] ?? null;
}

/** What an agent whose sign-in and program are its own still needs, one key per sentence; null while it is asked, and when it is ready. */
export type NextStepKey = 'loginUnconfirmed' | 'signInTerminal' | 'signInGuide' | 'installGuide' | 'cantDetect' | 'needsNode' | 'needsUv' | 'noChat';

/** A sign-in splits two ways: a known terminal command repairs it, or only the agent's own guide can say how. */
export function nextStepOf(lane: ChatLane, signsInFromTerminal: boolean): NextStepKey | null {
  switch (lane.reason) {
    case 'ready':
    case 'checking':
    case 'detecting':
      return null;
    case 'signIn':
      return signsInFromTerminal ? 'signInTerminal' : 'signInGuide';
    case 'install':
      return 'installGuide';
    case 'loginUnconfirmed':
    case 'cantDetect':
    case 'needsNode':
    case 'needsUv':
      return lane.reason;
    case 'noInAppChat':
    case 'noInAppChatYet':
    case 'noAcp':
      return 'noChat';
  }
}
