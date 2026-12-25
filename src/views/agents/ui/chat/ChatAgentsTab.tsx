import type { ReactNode } from 'react';

import { AGENT_CLIENTS, type AgentClientId } from '@/entities/vault-session';
import { forgetSheetRequest, useSheetRequestEndsOnLeave } from '@/features/agent-setup';
import { AGENTS_PAGE_SELECTION_KEY } from '@/shared/lib/agent-chat/agents-page-selection';
import { announceAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';

import { chatAgentListOf, selectedEntryOf } from '../../model/chat-agents';
import type { useAgentRuntimes } from '../../model/use-agent-runtimes';
import { ChatAgentDetail } from './ChatAgentDetail';
import { ChatAgentsEmpty } from './ChatAgentsEmpty';
import { ChatAgentList } from './ChatAgentList';

/**
 * The agents tab: every agent on the darker frame at the left and the chosen one's page beside it, both as
 * tall as the window and each scrolling by itself.
 */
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
  useSheetRequestEndsOnLeave();
  const [selectedId, setSelectedId] = useArrivalMemory<string | null>(AGENTS_PAGE_SELECTION_KEY, null);
  const list = chatAgentListOf(runtimes.runtimes ?? [], AGENT_CLIENTS, runtimes.loginChecked);
  const selected = selectedEntryOf(list, selectedId);
  const detailScroll = useKeptScroll(selected && `agents:detail:${selected.id}`);
  /* Detection answered with no agent at all, so the detail has nothing to show but the ways to get one. */
  const nothingFound = runtimes.runtimes !== null && selected === null;
  return (
    <div data-testid="agents-chat" className="flex min-h-0 min-w-0 flex-1 bg-[color:var(--color-elevated)]">
      {nothingFound ? null : (
        <ChatAgentList
          list={list}
          detecting={runtimes.runtimes === null}
          finding={runtimes.checking || runtimes.runtimes === null}
          selectedId={selected?.id ?? null}
          onSelect={(id) => {
            forgetSheetRequest();
            setSelectedId(id);
          }}
        />
      )}
      <div ref={detailScroll} data-testid="agents-chat-page" className="atlas-scroll-quiet min-h-0 min-w-0 flex-1 overflow-y-auto">
        {selected ? (
          <ChatAgentDetail
            key={selected.id}
            entry={selected}
            above={above}
            hasMcp={selected.client !== null && mcpClients.has(selected.client.id)}
            onOpenChat={onOpenChat}
            onOpenMcp={() => onOpenMcp(selected.client?.id ?? null)}
            onRuntimesChanged={runtimes.findAgain}
            onKeepSelected={() => setSelectedId(selected.id)}
          />
        ) : nothingFound ? (
          <ChatAgentsEmpty
            checking={runtimes.checking}
            onFound={runtimes.findAgain}
            onReady={(runtimeId) => {
              runtimes.findAgain();
              announceAcpRuntimesChanged(runtimeId);
            }}
            onOpenChat={onOpenChat}
          />
        ) : null}
      </div>
    </div>
  );
}
