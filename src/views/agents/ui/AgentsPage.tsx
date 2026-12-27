import { RefreshCw } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from '@tanstack/react-router';

import { ModelConnections } from '@/widgets/app-settings-menu';
import { MacHandTab, useIsHandOffered } from '@/features/mac-hand';
import { useVaultConnectors } from '@/features/mcp-connectors';
import { AGENT_CLIENTS } from '@/entities/vault-session';
import { announceAgentRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { Button, PageHeaderBar, TabBar } from '@/shared/ui';
import { TextPress } from '@/shared/ui/controls/text-press';
import { Input } from '@/shared/ui/fields/input';
import { Link } from '@/shared/ui/routing/link';
import { withoutRouteFocus } from '@/shared/ui/routing/route-focus-manager';
import { useTabKeptOnMenuPress } from '@/shared/ui/routing/use-tab-kept-on-menu-press';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { queueAgentChatIntent } from '@/shared/lib/agent-chat/agent-chat-intent';
import { controlClass } from '@/shared/ui/control-class';
import { cn } from '@/shared/lib/cn';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { useSwapHeight } from '@/shared/lib/render-timing/use-presence';
import { PAGE_FRAME, PAGE_FRAME_FORM, PAGE_LEDE } from '@/shared/ui/tokens/page-frame';
import { agentsSearch } from '@/shared/lib/navigation/screen-searches';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { usePageFolds } from '@/shared/lib/navigation/use-page-folds';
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
 * The MCP tab's page box. The agents tab wears none: its list and page start at the rail and meet every
 * edge, as the work screen's do, and the bar's frame is theirs on all three tabs so it never moves.
 */
const WORK_FRAME = cn(PAGE_FRAME, 'pb-6 md:pt-5 lg:pb-12');

/** Agent setup: installing, signing in to and connecting the coding agents, and the models Atlas's own agent uses. */
export function AgentsPage({ search }: { search: AgentsSearch }) {
  const t = useTranslations('agents');
  const tHand = useTranslations('macHand');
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
  const { tab: chosen, pressed } = useTabKeptOnMenuPress(current, named, landing);
  const isHandOffered = useIsHandOffered();
  // An address or a kept choice may still name the apps in a build, or on a computer, without them.
  const tab = chosen === 'apps' && !isHandOffered ? 'agents' : chosen;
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
  const folds = usePageFolds();
  const [listSeat, setListSeat] = useState<HTMLElement | null>(null);
  const runtimes = useAgentRuntimes(tab !== 'models' && tab !== 'apps');
  const [query, setQuery] = useArrivalMemory('agents:list-query', '');

  const selectTab = (next: string) => {
    const nextTab = AGENTS_VIEW_TABS.find((candidate) => candidate === next);
    if (!nextTab) return;
    remember(nextTab);
    replaceSearch((previous) => withoutRouteFocus(withAgentsTab(previous, nextTab, landing)));
  };

  /* The chat tab is as tall as the window, so its list scrolls in its own column. */
  const fillsWindow = tab === 'agents';
  const strip = (
    <nav data-testid="agents-tabs" className="flex self-stretch">
      <TabBar
        placement="toolbar"
        idPrefix="agents"
        ariaLabel={t('workspace.aria')}
        activeKey={tab}
        onSelect={selectTab}
        items={TAB_ITEMS.filter((key) => key !== 'apps' || isHandOffered).map((key) => ({ key, label: key === 'apps' ? tHand('tab') : t(`workspace.${key}`), testId: `agents-tab-${key}` }))}
      />
    </nav>
  );
  const findAgain =
    tab === 'agents' ? (
      <div className="flex items-center gap-5">
        <Input
          aria-label={t('board.shelf.search')}
          size="md"
          type="search"
          autoComplete="off"
          spellCheck={false}
          value={query}
          placeholder={t('board.shelf.search')}
          data-testid="agents-shelf-search"
          onChange={(event) => setQuery(event.target.value)}
          className="w-60 @max-[40rem]/page:w-36"
        />
        {/* Both words hold one width, so the search box stays where it is. */}
        <TextPress data-testid="agents-find-again" title={folds ? t(runtimes.checking ? 'board.finding' : 'board.findAgain') : undefined} busy={runtimes.checking} disabled={runtimes.runtimes === null} className="grid justify-items-end" onClick={() => announceAgentRuntimesChanged()}>
          <RefreshCw aria-hidden size={ICON_SIZE.md} className="hidden @max-[40rem]/page:block" />
          <span aria-hidden={runtimes.checking} className={cn('@max-[40rem]/page:sr-only col-start-1 row-start-1', runtimes.checking && 'invisible')}>{t('board.findAgain')}</span>
          <span aria-hidden={!runtimes.checking} className={cn('@max-[40rem]/page:sr-only col-start-1 row-start-1', !runtimes.checking && 'invisible')}>{t('board.finding')}</span>
        </TextPress>
      </div>
    ) : tab !== 'mcp' ? null : (
      <Button
        variant="outline"
        size="sm"
        data-testid="agents-find-again"
        disabled={runtimes.checking || runtimes.runtimes === null}
        onClick={() => announceAgentRuntimesChanged()}
      >
        {runtimes.checking ? t('board.finding') : t('board.findAgain')}
      </Button>
    );
  const back = current.returnTo === 'changes' ? (
    <Link to="/$locale/changes/" className={controlClass({ shape: 'chip', hoverSurface: 'lift', hoverInk: 'strong', className: 'mb-4 w-fit' })}>
      {tBriefing('back')}
    </Link>
  ) : null;
  const panel = (
    <div
      ref={panelHostRef}
      role="tabpanel"
      id={`agents-tabpanel-${tab}`}
      aria-labelledby={`agents-tab-${tab}`}
      data-testid="agents-tabpanel"
      className={cn(
        'min-w-0',
        fillsWindow && 'flex min-h-0 flex-1 flex-col',
        tab === 'models' && cn(PAGE_FRAME_FORM, 'pb-6 md:pt-10'),
        tab === 'mcp' && WORK_FRAME,
      )}
    >
      {fillsWindow ? null : back}
      {tab === 'models' ? (
        <>
          <p data-testid="agents-lede" className={`max-w-2xl ${PAGE_LEDE}`}>
            {t('models.lede')}
          </p>
          <section className="mt-5 min-w-0" aria-label={t('workspace.models')}>
            <ModelConnections />
          </section>
        </>
      ) : tab === 'apps' ? <MacHandTab /> : (
        <AgentTabs listSeat={listSeat} tab={tab} back={back} search={current} runtimes={runtimes} query={query} onOpenChat={openChatOnMap} />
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
      className={cn('flex flex-col', fillsWindow ? 'h-full min-h-0' : 'flex-1')}
      data-agents-tab={tab}
    >
      <PageHeaderBar frame="page" title={t('title')} list={tab === 'mcp' ? <span ref={setListSeat} className="contents" /> : null} tabs={strip} actions={findAgain} />
      {panel}
    </main>
  );
}

const TAB_ITEMS: readonly AgentsTab[] = ['agents', 'mcp', 'models', 'apps'];

/** The two tabs that read the folder's MCP facts: the agent's page leads to its MCP path, the MCP tab is made of them. */
function AgentTabs({
  tab,
  back,
  search,
  runtimes,
  query,
  onOpenChat,
  listSeat,
}: {
  /** In the title bar: where the press that brings the MCP tab's agents stands on a narrow page. */
  listSeat: HTMLElement | null;
  tab: 'agents' | 'mcp';
  back: ReactNode;
  search: AgentsSearch;
  runtimes: ReturnType<typeof useAgentRuntimes>;
  query: string;
  onOpenChat: (runtimeId: string) => void;
}) {
  const folder = useFolderMcp();
  if (tab === 'agents') {
    return (
      <ChatAgentsTab
        runtimes={runtimes}
        query={query}
        // Every agent but the two Atlas writes for takes the entry Cursor does: it names the folder by its whole path.
        folder={{ text: folder.handle && folder.server.launch ? folder.configTextOf('cursor') : null, folderOpen: folder.handle !== null }}
        above={back}
        onOpenChat={onOpenChat}
      />
    );
  }
  const rows = buildAgentRows({
    runtimes: runtimes.runtimes,
    clients: AGENT_CLIENTS,
    mcpFactsOf: folder.mcpFactsOf,
    loginChecked: runtimes.loginChecked,
  }).filter((row) => row.client !== null);
  return (
    <McpScreen
      listSeat={listSeat}
      search={search}
      rows={rows}
      folder={folder}
      ready={runtimes.runtimes !== null && !folder.server.pending}
      checking={runtimes.checking}
      onCheck={() => {
        void folder.readAgain();
        runtimes.findAgain();
      }}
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
  listSeat,
}: {
  listSeat: HTMLElement | null;
  search: AgentsSearch;
  rows: ReturnType<typeof buildAgentRows>;
  folder: ReturnType<typeof useFolderMcp>;
  ready: boolean;
  checking: boolean;
  onCheck: () => void;
}) {
  const connectors = useVaultConnectors(folder.handle);
  /* An `install` link opens the add-server dialog, which owns focus: the landing only scrolls. */
  useConnectorsLanding(landsOnConnectors(search), ready && connectors.status !== 'loading', !search.install);
  return (
    <McpTab
      listSeat={listSeat}
      rows={rows}
      handle={folder.handle}
      connectors={connectors}
      lastReadAt={folder.lastReadAt}
      onCheck={onCheck}
      checking={checking}
      server={{ state: folder.server.pending ? 'pending' : folder.server.launch ? 'ready' : 'missing', reason: folder.server.reason }}
      feedback={folder.feedback}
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
