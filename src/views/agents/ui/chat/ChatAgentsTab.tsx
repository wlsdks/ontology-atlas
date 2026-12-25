import type { ReactNode } from 'react';

import { AGENT_CLIENTS, type AgentClientId } from '@/entities/vault-session';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';

import { chatAgentListOf } from '../../model/chat-agents';
import type { useAgentRuntimes } from '../../model/use-agent-runtimes';
import { AgentsBoard } from './AgentsBoard';

/** The agents tab: one page that scrolls by itself under the tabs. */
export function ChatAgentsTab({
  runtimes,
  mcpClients,
  above,
  onOpenChat,
  onOpenMcp,
}: {
  runtimes: ReturnType<typeof useAgentRuntimes>;
  /** The agents the MCP tab has a page for. */
  mcpClients: ReadonlySet<AgentClientId>;
  /** What stands over the page: the way back to the screen that led here. */
  above: ReactNode;
  onOpenChat: (runtimeId: string) => void;
  onOpenMcp: (client: AgentClientId | null) => void;
}) {
  const scroll = useKeptScroll('agents:chat');
  return (
    <div ref={scroll} data-testid="agents-chat" className="atlas-scroll-quiet min-h-0 min-w-0 flex-1 overflow-y-auto">
      <AgentsBoard
        list={runtimes.runtimes && chatAgentListOf(runtimes.runtimes, AGENT_CLIENTS, runtimes.loginChecked)}
        finding={runtimes.checking}
        mcpClients={mcpClients}
        above={above}
        onOpenChat={onOpenChat}
        onOpenMcp={onOpenMcp}
        onRuntimesChanged={runtimes.findAgain}
      />
    </div>
  );
}
