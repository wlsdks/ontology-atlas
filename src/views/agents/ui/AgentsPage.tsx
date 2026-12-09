import { useTranslations } from 'use-intl';
import { useCallback, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';

import { ModelConnections } from '@/widgets/app-settings-menu';
import { useVaultConnectors } from '@/features/mcp-connectors';
import { AGENT_CLIENTS } from '@/entities/vault-session';
import { Button, PageHeaderBar, TabBar } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { TermHint } from '@/shared/ui/hints/term-hint';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { queueAgentChatIntent } from '@/shared/lib/agent-chat/agent-chat-intent';
import { controlClass } from '@/shared/ui/control-class';
import { cn } from '@/shared/lib/cn';
import { useSwapHeight } from '@/shared/lib/render-timing/use-presence';
import { PAGE_FRAME_FORM, PAGE_LEDE } from '@/shared/ui/tokens/page-frame';
import { agentsSearch } from '@/shared/lib/navigation/screen-searches';
import { useReplaceSearch } from '@/shared/lib/navigation/use-replace-search';
import { useScreenSearch } from '@/shared/lib/navigation/use-screen-search';

import { AGENTS_VIEW_TABS, agentsLandingOf, agentsTabOf, withAgentsTab, type AgentsSearch } from '../lib/agents-tab-state';
import { buildAgentRows, shelfOf } from '../model/agent-paths';
import { useAgentRuntimes } from '../model/use-agent-runtimes';
import { useFolderMcp } from '../model/use-folder-mcp';
import { useBoardLanding } from '../model/use-board-landing';
import { AgentShelf } from './AgentShelf';
import { AgentsBoard } from './AgentsBoard';
import { FolderSide } from './FolderSide';

/** The board's frame: it fills the window at every width, never a centred column. */
const WIDE_FRAME = 'px-5 md:px-10 min-[125rem]:px-12';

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
  const tab = agentsTabOf(current);
  const replaceSearch = useReplaceSearch<AgentsSearch>();
  /* Panels differ in height; swapping them in one frame would drop the scroll position. */
  const { hostRef: panelHostRef, capture: capturePanelHeight } = useSwapHeight(tab);
  const [shownTab, setShownTab] = useState(tab);
  if (tab !== shownTab) {
    setShownTab(tab);
    capturePanelHeight();
  }
  const runtimes = useAgentRuntimes(tab === 'agents');

  const selectTab = (next: string) => {
    const nextTab = AGENTS_VIEW_TABS.find((candidate) => candidate === next);
    if (nextTab) replaceSearch((previous) => withAgentsTab(previous, nextTab));
  };

  return (
    /*
     * Each destination view owns `<main>`, not the shell, or "skip to content" has no target.
     * The `max-lg:pb-…` reserves the bottom tab bar, or it hides the last line.
     */
    <main id="main" tabIndex={-1} data-testid="agents-page" className="flex flex-1 flex-col" data-agents-tab={tab}>
      <PageHeaderBar
        frame="page"
        title={t('title')}
        tabs={
          <nav data-testid="agents-tabs">
            <TabBar
              variant="segmented"
              idPrefix="agents"
              ariaLabel={t('workspace.aria')}
              activeKey={tab}
              onSelect={selectTab}
              items={[
                { key: 'agents', label: t('workspace.agents'), testId: 'agents-tab-agents' },
                { key: 'models', label: t('workspace.models'), testId: 'agents-tab-models' },
              ]}
            />
          </nav>
        }
        actions={
          tab === 'agents' ? (
            <Button
              variant="outline"
              size="sm"
              data-testid="agents-find-again"
              disabled={runtimes.checking || runtimes.runtimes === null}
              onClick={runtimes.findAgain}
            >
              {runtimes.checking ? t('board.finding') : t('board.findAgain')}
            </Button>
          ) : null
        }
      />
      <div
        ref={panelHostRef}
        role="tabpanel"
        id={`agents-tabpanel-${tab}`}
        aria-labelledby={`agents-tab-${tab}`}
        data-testid="agents-tabpanel"
        className={cn(
          'min-w-0 pt-5 pb-6 max-lg:pb-[calc(var(--topology-mobile-bottom-tab-reserve)+24px)]',
          tab === 'agents' ? WIDE_FRAME : cn(PAGE_FRAME_FORM, 'pt-8 md:pt-10'),
        )}
      >
        {current.returnTo === 'changes' ? (
          <Link to="/$locale/changes/" className={controlClass({ shape: 'chip', hoverSurface: 'lift', hoverInk: 'strong', className: 'mb-4 w-fit' })}>
            {tBriefing('back')}
          </Link>
        ) : null}
        {tab === 'agents' ? (
          <AgentsBoardScreen search={current} runtimes={runtimes} onOpenChat={openChatOnMap} />
        ) : (
          <>
            <p data-testid="agents-lede" className={`max-w-2xl ${PAGE_LEDE}`}>
              {t('models.lede')}
            </p>
            <section className="mt-5 min-w-0" aria-label={t('workspace.models')}>
              <ModelConnections />
            </section>
          </>
        )}
      </div>
    </main>
  );
}

/**
 * The agents view: the board (the winner) with the not-installed shelf under it, and the folder's
 * own facts beside it from 1280px, below it under that.
 */
function AgentsBoardScreen({
  search,
  runtimes,
  onOpenChat,
}: {
  search: AgentsSearch;
  runtimes: ReturnType<typeof useAgentRuntimes>;
  onOpenChat: (runtimeId: string) => void;
}) {
  const t = useTranslations('agents');
  const folder = useFolderMcp();
  const connectors = useVaultConnectors(folder.handle);
  const rows = buildAgentRows({
    runtimes: runtimes.runtimes,
    clients: AGENT_CLIENTS,
    mcpFactsOf: folder.mcpFactsOf,
    loginChecked: runtimes.loginChecked,
  });
  const shelf = shelfOf(runtimes.runtimes ?? [], rows);
  /* An `install` link opens the add-server dialog, which owns focus: the landing only scrolls. */
  useBoardLanding(agentsLandingOf(search), runtimes.runtimes !== null && !folder.server.pending, connectors.status !== 'loading', !search.install);
  return (
    <div className="grid min-w-0 gap-y-4 xl:grid-cols-[minmax(0,1fr)_380px] xl:gap-x-6 min-[125rem]:grid-cols-[minmax(0,1fr)_600px] min-[125rem]:gap-x-8 min-[125rem]:gap-y-5">
      <p data-testid="agents-lede" className={cn(PAGE_LEDE, 'xl:col-span-2')}>
        {t('lede')} <TermHint term="mcp" />
      </p>
      <div className="contents min-w-0 xl:flex xl:flex-col xl:gap-4 min-[125rem]:gap-5">
        <div className="order-1 min-w-0">
          <AgentsBoard
            rows={rows}
            folderName={folder.folderName}
            feedback={folder.feedback}
            onOpenChat={onOpenChat}
            onConnect={(client) => void folder.connect(client)}
            onCopyFix={(client) => void folder.copyFix(client)}
            onCopyConfig={(client) => void folder.copyConfig(client)}
            onRuntimesChanged={runtimes.findAgain}
          />
        </div>
        {shelf.agents.length > 0 ? (
          <div className="order-3 min-w-0">
            <AgentShelf agents={shelf.agents} featured={shelf.featured} loginChecked={runtimes.loginChecked} onRuntimesChanged={runtimes.findAgain} />
          </div>
        ) : null}
      </div>
      <aside className="order-2 grid min-w-0 content-start gap-3 max-xl:grid-cols-2 max-xl:gap-x-4">
        <FolderSide
          handle={folder.handle}
          connectors={connectors}
          connectedCount={rows.filter((row) => row.mcp.state === 'open').length}
          lastReadAt={folder.lastReadAt}
          server={{ state: folder.server.pending ? 'pending' : folder.server.launch ? 'ready' : 'missing', reason: folder.server.reason }}
        />
      </aside>
    </div>
  );
}
