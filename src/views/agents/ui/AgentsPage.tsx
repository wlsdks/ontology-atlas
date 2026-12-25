import { useTranslations } from 'use-intl';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';

import { ModelConnections } from '@/widgets/app-settings-menu';
import { useVaultConnectors } from '@/features/mcp-connectors';
import { AGENT_CLIENTS, type AgentClientId } from '@/entities/vault-session';
import { announceAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { Button, PageHeaderBar, TabBar } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { withoutRouteFocus } from '@/shared/ui/routing/route-focus-manager';
import { useTabKeptOnMenuPress } from '@/shared/ui/routing/use-tab-kept-on-menu-press';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { queueAgentChatIntent } from '@/shared/lib/agent-chat/agent-chat-intent';
import { controlClass } from '@/shared/ui/control-class';
import { cn } from '@/shared/lib/cn';
import { useSwapHeight } from '@/shared/lib/render-timing/use-presence';
import { PAGE_FRAME, PAGE_FRAME_FORM, PAGE_LEDE } from '@/shared/ui/tokens/page-frame';
import { agentsSearch } from '@/shared/lib/navigation/screen-searches';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import { useScreenSearch } from '@/shared/lib/navigation/use-screen-search';

import { AGENTS_VIEW_TABS, landsOnConnectors, namedTabOf, withAgentsTab, type AgentsSearch, type AgentsTab } from '../lib/agents-tab-state';
import { buildAgentRows } from '../model/agent-paths';
import { useAgentRuntimes } from '../model/use-agent-runtimes';
import { useAgentsLanding } from '../model/use-agents-landing';
import { useConnectorsLanding } from '../model/use-connectors-landing';
import { useFolderMcp } from '../model/use-folder-mcp';
import { ChatAgentsTab } from './chat/ChatAgentsTab';
import { McpTab } from './mcp/McpTab';

/**
 * The agent tabs are a work area, so they wear the title bar's own box: the body's edges stand where
 * the bar's folder name and last action do, and wider windows add equal margins. The rhythm under
 * the bar stays the tabs' own.
 */
const WORK_FRAME = cn(PAGE_FRAME, 'md:pt-5 lg:pb-6');

/** Agent setup: installing, signing in to and connecting the coding agents, and the models Atlas's own agent uses. */
export function AgentsPage({ search }: { search: AgentsSearch }) {
  const t = useTranslations('agents');
  const tBriefing = useTranslations('gitBriefing');
  const navigate = useNavigate({ from: '/$locale' });
  const openChatOnMap = useCallback(
    (runtimeId: string) => {
      queueAgentChatIntent(runtimeId);
      void navigate(DESTINATION_ADDRESS.map);
    },
    [navigate],
  );

  // Read as of the router's latest navigation: a tab chosen by keyboard is focused and selected in one render.
  const current = useScreenSearch(search, agentsSearch);
  const { landing, remember } = useAgentsLanding();
  const named = namedTabOf(current);
  const { tab, pressed } = useTabKeptOnMenuPress(current, named, landing);
  const replaceSearch = useReplaceSearch<AgentsSearch>();
  useEffect(() => {
    if (pressed && tab !== landing) replaceSearch((previous) => withAgentsTab(previous, tab, landing));
  }, [landing, pressed, replaceSearch, tab]);
  // A tab a link opened is the one the person left as much as one they chose.
  useEffect(() => {
    if (named !== undefined) remember(named);
  }, [named, remember]);
  /* Panels differ in height; swapping them in one frame would drop the scroll position. */
  const { hostRef: panelHostRef, capture: capturePanelHeight } = useSwapHeight(tab);
  const [shownTab, setShownTab] = useState(tab);
  if (tab !== shownTab) {
    setShownTab(tab);
    capturePanelHeight();
  }
  const runtimes = useAgentRuntimes(tab !== 'models');
  /* The agent a chat detail's "MCP" press asked for, so the MCP tab opens on it. */
  const [mcpClient, setMcpClient] = useState<AgentClientId | null>(null);

  const selectTab = (next: string) => {
    const nextTab = AGENTS_VIEW_TABS.find((candidate) => candidate === next);
    if (!nextTab) return;
    remember(nextTab);
    replaceSearch((previous) => withoutRouteFocus(withAgentsTab(previous, nextTab, landing)));
  };
  const openMcp = (client: AgentClientId | null) => {
    setMcpClient(client);
    selectTab('mcp');
  };

  /* The chat tab is as tall as the window, so its list scrolls in its own column. */
  const fillsWindow = tab === 'agents';
  /* With nothing found the chat tab's empty detail offers the search again, so the bar does not. */
  const nothingFound = runtimes.runtimes !== null && runtimes.runtimes.length === 0;
  const strip = (
    <nav data-testid="agents-tabs" className="flex self-stretch">
      <TabBar
        placement="toolbar"
        idPrefix="agents"
        ariaLabel={t('workspace.aria')}
        activeKey={tab}
        onSelect={selectTab}
        items={TAB_ITEMS.map((key) => ({ key, label: t(`workspace.${key}`), testId: `agents-tab-${key}` }))}
      />
    </nav>
  );
  const findAgain =
    tab === 'models' || (tab === 'agents' && nothingFound) ? null : (
      <Button
        variant="outline"
        size="sm"
        data-testid="agents-find-again"
        disabled={runtimes.checking || runtimes.runtimes === null}
        // The setup card reads the computer for itself, so it hears the press as the list does.
        onClick={() => announceAcpRuntimesChanged()}
      >
        {runtimes.checking ? t('board.finding') : t('board.findAgain')}
      </Button>
    );
  const panel = (
    <div
      ref={panelHostRef}
      role="tabpanel"
      id={`agents-tabpanel-${tab}`}
      aria-labelledby={`agents-tab-${tab}`}
      data-testid="agents-tabpanel"
      className={cn(
        'min-w-0 pb-6',
        tab === 'models' ? cn(PAGE_FRAME_FORM, 'md:pt-10') : WORK_FRAME,
        fillsWindow && 'flex min-h-0 flex-1 flex-col',
        tab === 'mcp' && 'lg:pb-12',
      )}
    >
      {current.returnTo === 'changes' ? (
        <Link to="/$locale/changes/" className={controlClass({ shape: 'chip', hoverSurface: 'lift', hoverInk: 'strong', className: 'mb-4 w-fit' })}>
          {tBriefing('back')}
        </Link>
      ) : null}
      {tab === 'models' ? (
        <>
          <p data-testid="agents-lede" className={`max-w-2xl ${PAGE_LEDE}`}>
            {t('models.lede')}
          </p>
          <section className="mt-5 min-w-0" aria-label={t('workspace.models')}>
            <ModelConnections />
          </section>
        </>
      ) : (
        <AgentTabs tab={tab} search={current} runtimes={runtimes} mcpClient={mcpClient} onOpenChat={openChatOnMap} onOpenMcp={openMcp} />
      )}
    </div>
  );

  return (
    /*
     * Each destination view owns `<main>`, not the shell, or "skip to content" has no target.
     * The `max-lg:pb-…` reserves the bottom tab bar, or it hides the last line.
     */
    <main
      id="main"
      tabIndex={-1}
      data-testid="agents-page"
      className={cn('flex flex-1 flex-col', fillsWindow && 'min-h-[36rem]')}
      data-agents-tab={tab}
    >
      <PageHeaderBar frame="page" title={t('title')} tabs={strip} actions={findAgain} />
      {panel}
    </main>
  );
}

const TAB_ITEMS: readonly AgentsTab[] = ['agents', 'mcp', 'models'];

/** The two tabs that read the folder's MCP facts: the chat detail names its MCP path, the MCP tab is made of them. */
function AgentTabs({
  tab,
  search,
  runtimes,
  mcpClient,
  onOpenChat,
  onOpenMcp,
}: {
  tab: 'agents' | 'mcp';
  search: AgentsSearch;
  runtimes: ReturnType<typeof useAgentRuntimes>;
  mcpClient: AgentClientId | null;
  onOpenChat: (runtimeId: string) => void;
  onOpenMcp: (client: AgentClientId | null) => void;
}) {
  const folder = useFolderMcp();
  const rows = buildAgentRows({
    runtimes: runtimes.runtimes,
    clients: AGENT_CLIENTS,
    mcpFactsOf: folder.mcpFactsOf,
    loginChecked: runtimes.loginChecked,
  }).filter((row) => row.client !== null);
  if (tab === 'agents') {
    return (
      <ChatAgentsTab runtimes={runtimes} mcpRows={rows} onOpenChat={onOpenChat} onOpenMcp={onOpenMcp} />
    );
  }
  return (
    <McpScreen
      search={search}
      rows={rows}
      folder={folder}
      ready={runtimes.runtimes !== null && !folder.server.pending}
      checking={runtimes.checking}
      onCheck={() => {
        void folder.readAgain();
        runtimes.findAgain();
      }}
      initialClient={mcpClient}
    />
  );
}

function McpScreen({
  search,
  rows,
  folder,
  ready,
  checking,
  onCheck,
  initialClient,
}: {
  search: AgentsSearch;
  rows: ReturnType<typeof buildAgentRows>;
  folder: ReturnType<typeof useFolderMcp>;
  ready: boolean;
  checking: boolean;
  onCheck: () => void;
  initialClient: AgentClientId | null;
}) {
  const connectors = useVaultConnectors(folder.handle);
  /* An `install` link opens the add-server dialog, which owns focus: the landing only scrolls. */
  useConnectorsLanding(landsOnConnectors(search), ready && connectors.status !== 'loading', !search.install);
  return (
    <McpTab
      rows={rows}
      handle={folder.handle}
      connectors={connectors}
      lastReadAt={folder.lastReadAt}
      onCheck={onCheck}
      checking={checking}
      server={{ state: folder.server.pending ? 'pending' : folder.server.launch ? 'ready' : 'missing', reason: folder.server.reason }}
      feedback={folder.feedback}
      initialClient={initialClient}
      onConnect={(client) => void folder.connect(client)}
      onDisconnect={() => void folder.disconnect()}
      onCopyFix={(client) => void folder.copyFix(client)}
      onCopyConfig={(client) => void folder.copyConfig(client)}
      startFolder={folder.startFolder}
      entryOnDisk={folder.entryOnDisk}
      configTextOf={(client) => (folder.server.launch ? folder.configTextOf(client) : null)}
    />
  );
}
