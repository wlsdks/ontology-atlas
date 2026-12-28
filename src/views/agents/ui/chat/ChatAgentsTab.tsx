import type { ReactNode } from 'react';

import { AGENT_CLIENTS } from '@/entities/vault-session';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';

import { chatAgentListOf } from '../../model/chat-agents';
import type { useAgentRuntimes } from '../../model/use-agent-runtimes';
import { useFindsInstalled } from '../../model/use-finds-installed';
import { AgentsBoard } from './AgentsBoard';
import type { FolderEntry } from './ConnectSheet';

/** The agents tab: one page that scrolls by itself under the tabs. */
export function ChatAgentsTab({
  runtimes,
  query,
  folder,
  above,
  onOpenChat,
}: {
  runtimes: ReturnType<typeof useAgentRuntimes>;
  /** The name typed in the bar. */
  query: string;
  folder: FolderEntry;
  /** What stands over the page: the way back to the screen that led here. */
  above: ReactNode;
  onOpenChat: (runtimeId: string) => void;
}) {
  const list = runtimes.runtimes && chatAgentListOf(runtimes.runtimes, AGENT_CLIENTS, runtimes.loginChecked);
  useFindsInstalled(list?.chats.some((entry) => entry.lane.reason === 'install') ?? false, runtimes.findInstalled);
  const scroll = useKeptScroll('agents:chat');
  return (
    <div ref={scroll} data-testid="agents-chat" className="atlas-scroll-quiet min-h-0 min-w-0 flex-1 overflow-y-auto">
      <AgentsBoard
        list={list}
        finding={runtimes.checking}
        query={query}
        folder={folder}
        above={above}
        onOpenChat={onOpenChat}
        onRuntimesChanged={runtimes.findAgain}
      />
    </div>
  );
}
