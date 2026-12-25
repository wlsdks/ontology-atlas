import { isGuardedRuntime } from '@/features/acp-session';
import { AGENT_PROGRAMS } from '@/shared/contract/agent-programs';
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
  install: InstallWay;
}

/**
 * How its program comes to this computer: it is here, the app installs a pinned one, the maker's page
 * says how, or Atlas has no recorded program to look for and cannot tell.
 */
export type InstallWay = 'here' | 'app' | 'guide' | 'unknown';

export interface ChatAgentList {
  /** Agents a chat can open for: the ones on this computer, then the ones to install. */
  chats: ChatAgentEntry[];
  /** Agents no install or sign-in brings into a chat here, found on this computer. */
  here: ChatAgentEntry[];
  /** The same, not found. */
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

/** The states that name something else than the program: they say nothing of whether it is here. */
const PROGRAM_UNSEEN: ReadonlySet<AcpRuntimeStatus['state']> = new Set(['cli-unknown', 'node-missing', 'uvx-missing']);

function installWayOf(runtime: AcpRuntimeStatus): InstallWay {
  if (isHere(runtime)) return 'here';
  if (PROGRAM_UNSEEN.has(runtime.state)) return 'unknown';
  return runtime.installable && runtime.state === 'cli-missing' ? 'app' : 'guide';
}

/**
 * On this computer first, then the ones to install, then the ones this app cannot chat with; in each group the MCP targets' agents lead in their own
 * order, then the agents people ask for by name, then by name.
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
    .map((runtime) => ({ runtime, rank: rankOf(runtime.id) }))
    .sort((left, right) => left.rank - right.rank || left.runtime.label.localeCompare(right.runtime.label, 'en', { sensitivity: 'base' }))
    .map(({ runtime }): ChatAgentEntry => {
      const client = clientOf.get(runtime.id) ?? null;
      const chats = isGuardedRuntime(runtime.id, runtime.isolated);
      return {
        id: runtime.id,
        label: AGENT_PROGRAMS.find(program => program.id === runtime.id)?.name ?? client?.name ?? runtime.label,
        runtime,
        client,
        // Installing or signing in brings no chat here, so neither is offered as its next step.
        lane: chats ? chatLaneOf(runtime, loginChecked, client !== null) : { state: 'none', reason: client ? 'noInAppChat' : 'noInAppChatYet', action: null },
        chats,
        install: installWayOf(runtime),
      };
    });
  return {
    chats: [
      ...entries.filter((entry) => entry.chats && isHere(entry.runtime)),
      ...entries.filter((entry) => entry.chats && !isHere(entry.runtime)),
    ],
    here: entries.filter((entry) => !entry.chats && entry.install === 'here'),
    others: entries.filter((entry) => !entry.chats && entry.install !== 'here'),
  };
}
