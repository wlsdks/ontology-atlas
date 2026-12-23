import { useTranslations } from 'use-intl';

import { AGENT_CLIENTS, type AgentClientId } from '@/entities/vault-session';
import { forgetSheetRequest, useSheetRequestEndsOnLeave } from '@/features/agent-setup';
import { AGENTS_PAGE_SELECTION_KEY } from '@/shared/lib/agent-chat/agents-page-selection';
import { announceAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { cn } from '@/shared/lib/cn';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { InfoHint } from '@/shared/ui';
import { TermHint } from '@/shared/ui/hints/term-hint';
import { PAGE_LEDE } from '@/shared/ui/tokens/page-frame';

import type { AgentRow } from '../../model/agent-paths';
import { chatAgentListOf, selectedEntryOf } from '../../model/chat-agents';
import type { useAgentRuntimes } from '../../model/use-agent-runtimes';
import { ChatAgentDetail } from './ChatAgentDetail';
import { ChatAgentsEmpty } from './ChatAgentsEmpty';
import { ChatAgentList } from './ChatAgentList';

/**
 * The chat tab: every agent the app can talk to beside the map, a list on the left and the chosen
 * one's detail on the right, both as tall as the window so the list scrolls inside its own column.
 */
export function ChatAgentsTab({
  runtimes,
  mcpRows,
  onOpenChat,
  onOpenMcp,
}: {
  runtimes: ReturnType<typeof useAgentRuntimes>;
  /** The MCP targets' rows, so an agent's detail can name its other path into the folder. */
  mcpRows: readonly AgentRow[];
  onOpenChat: (runtimeId: string) => void;
  onOpenMcp: (client: AgentClientId | null) => void;
}) {
  const t = useTranslations('agents');
  const tRuntimes = useTranslations('nav.settingsMenu.runtimes');
  useSheetRequestEndsOnLeave();
  const [selectedId, setSelectedId] = useArrivalMemory<string | null>(AGENTS_PAGE_SELECTION_KEY, null);
  const list = chatAgentListOf(runtimes.runtimes ?? [], AGENT_CLIENTS, runtimes.loginChecked);
  const selected = selectedEntryOf(list, selectedId);
  const detailScroll = useKeptScroll(selected && `agents:detail:${selected.id}`);
  /*
   * Starting a chat links the person's credential files into the app's data folder
   * (`link_credentials`, `src-tauri/src/acp/isolation.rs`); said where a chat can start
   * (`tests/contract/security/acp-disk-disclosure.contract.test.ts`).
   */
  const chatCanStart = list.here.some((entry) => entry.lane.action === 'chat');
  /* Detection answered with no agent at all, so the detail has nothing to show but the ways to get one. */
  const nothingFound = runtimes.runtimes !== null && selected === null;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div data-testid="agents-lede" className={cn(PAGE_LEDE, 'flex items-center gap-1.5')}>
        {t('chat.lede')} <TermHint term="acp" />
        {chatCanStart ? (
          <InfoHint label={tRuntimes('hintLabel')} align="left">
            <p data-testid="app-settings-runtimes-disk-note" className="break-keep text-label leading-prose text-[color:var(--color-text-secondary)]">
              {tRuntimes('diskNote')}
            </p>
          </InfoHint>
        ) : null}
      </div>
      <div
        data-testid="agents-chat"
        className="grid min-h-0 flex-1 overflow-hidden rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] grid-cols-[minmax(17.5rem,22.5rem)_minmax(0,1fr)]"
      >
        <ChatAgentList
          list={list}
          detecting={runtimes.runtimes === null}
          selectedId={selected?.id ?? null}
          onSelect={(id) => {
            forgetSheetRequest();
            setSelectedId(id);
          }}
        />
        <div ref={detailScroll} className="atlas-scroll-quiet min-h-0 min-w-0 overflow-y-auto">
          {selected ? (
            <ChatAgentDetail
              key={selected.id}
              entry={selected}
              mcpLane={mcpRows.find((row) => row.client && row.client.id === selected.client?.id)?.mcp ?? null}
              onOpenChat={onOpenChat}
              onOpenMcp={() => onOpenMcp(selected.client?.id ?? null)}
              onRuntimesChanged={runtimes.findAgain}
              onKeepSelected={() => setSelectedId(selected.id)}
            />
          ) : nothingFound ? (
            <ChatAgentsEmpty
              checking={runtimes.checking}
              onFindAgain={runtimes.findAgain}
              onReady={(runtimeId) => {
                runtimes.findAgain();
                announceAcpRuntimesChanged(runtimeId);
                onOpenChat(runtimeId);
              }}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
