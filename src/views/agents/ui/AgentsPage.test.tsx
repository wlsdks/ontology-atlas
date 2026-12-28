import { act, fireEvent, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import ko from '../../../../messages/ko.json';
import type { AgentRuntimeStatus } from '@/shared/lib/agent-chat/agent-runtimes';
import { agentsSearch } from '@/shared/lib/navigation/screen-searches';
import { renderScreenInRouter } from '@/tests/helpers/app-router';
import { waitFor } from '@/tests/helpers/wait-for';
import type { McpFacts } from '../model/agent-paths';
import { AgentsPage } from './AgentsPage';

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const { navigateRecorder } = await import('@/tests/helpers/navigate-recorder');
  return { ...(await importOriginal<typeof import('@tanstack/react-router')>()), useNavigate: () => navigateRecorder({ push: vi.fn() }) };
});

vi.mock('@/widgets/app-settings-menu', () => ({
  ModelConnections: () => <div data-testid="model-connections" />,
  AgentSetupSection: ({ openerLabel }: { openerLabel: string }) => <button type="button">{openerLabel}</button>,
  buildMcpFirstCallsPacket: () => 'packet',
}));

vi.mock('@/features/mcp-connectors', () => ({
  useVaultConnectors: () => ({ status: 'ready', connectors: [], unread: { count: 0, hasSecret: false } }),
  ConnectorsPanel: () => <div data-testid="connectors-panel" />,
}));

const installing = vi.hoisted(() => ({ last: {} as Record<string, unknown>, node: vi.fn(), program: vi.fn() }));
vi.mock('@/features/agent-install', () => ({
  listenInstallProgress: async () => () => undefined,
  isTerminalInstallStage: (stage: string) => stage === 'done' || stage === 'failed',
  lastInstallProgress: async (id: string) => installing.last[id] ?? null,
  agentInstallPlan: async (id: string) => `npm install ${id}`,
  nodeInstallPlan: async () => 'curl node',
  installManagedNode: (id: string) => installing.node(id),
  installAgentCli: (id: string) => installing.program(id),
}));

vi.mock('@/features/docs-vault-local', () => ({ OpenVaultCta: () => <button type="button">open</button> }));

const detection = vi.hoisted(() => ({ list: [] as AgentRuntimeStatus[], calls: 0, probes: 0 }));
vi.mock('@/shared/lib/agent-chat/agent-runtimes', () => ({
  detectAgentRuntimes: (how?: { probeLogin?: boolean }) => {
    detection.calls += 1;
    if (how?.probeLogin) detection.probes += 1;
    return Promise.resolve(detection.list);
  },
}));

// A system whose terminals Atlas does not open, so that it knows no accounts there.
vi.mock('@/shared/lib/desktop-shell/native-invoke', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/desktop-shell/native-invoke')>()),
  nativeInvoke: () => null,
}));

/** Where a plain `/agents/` lands: the hook reads the open folder's config files, which this page test has none of. */
const landing = vi.hoisted(() => ({ tab: 'agents' as 'agents' | 'mcp' }));
vi.mock('../model/use-agents-landing', () => ({ useAgentsLanding: () => ({ landing: landing.tab, remember: () => undefined }) }));

const ENTRY = vi.hoisted(() => ({ shown: '"ontology-atlas": { "command": "/mine" }', alone: false, blocked: null as 'mcp-entry-twice' | 'mcp-file-linked' | null, edited: false }));
const folder = vi.hoisted(() => ({ entry: null as typeof ENTRY | null, file: {} as Record<string, McpFacts['file']>, lastReadAt: null as number | null, readAgain: vi.fn(async () => undefined), disconnect: vi.fn(async () => undefined) }));
vi.mock('../model/use-folder-mcp', () => ({
  useFolderMcp: () => ({
    mcpFactsOf: (client: { id: string; files: readonly string[] }): Omit<McpFacts, 'agentPresent'> => ({
      path: client.files[0]!,
      writable: client.id === 'claude-code' || client.id === 'codex',
      file: folder.file[client.id] ?? null,
      folderOpen: true,
      server: 'ready',
    }),
    feedback: {},
    connect: vi.fn(),
    disconnect: folder.disconnect,
    copyFix: vi.fn(),
    copyConfig: vi.fn(),
    configTextOf: () => "{}",
    entryOnDisk: folder.entry,
    folderName: 'atlas-vault',
    handle: { name: 'atlas-vault' },
    lastReadAt: folder.lastReadAt,
    readAgain: folder.readAgain,
    server: { pending: false, launch: {}, reason: null },
  }),
}));

/** As detection answers: a program found on this computer has its path. */
const PROGRAM_FOUND = new Set<AgentRuntimeStatus['state']>(['ready', 'login-needed', 'login-unknown', 'node-missing', 'uvx-missing']);

function runtime(id: string, label: string, state: AgentRuntimeStatus['state'], extra: Partial<AgentRuntimeStatus> = {}): AgentRuntimeStatus {
  return {
    id, label, description: '', website: `https://example.test/${id}`, license: null, verified: true, icon: null, brandInk: null,
    state, cliPath: PROGRAM_FOUND.has(state) ? `/usr/local/bin/${id}` : null, 
    installable: false, ...extra,
  };
}

function renderPage() {
  return renderScreenInRouter(
    (search) => (
      <IntlProvider locale="ko" messages={ko}>
        <AgentsPage search={search} />
      </IntlProvider>
    ),
    { validateSearch: agentsSearch },
  );
}

beforeEach(() => {
  window.history.replaceState(null, '', '/ko/agents/');
  detection.list = [
    runtime('claude-acp', 'Claude Agent', 'ready'),
    runtime('codex-acp', 'Codex', 'ready'),
    runtime('cursor', 'Cursor', 'cli-missing'),
    runtime('gemini', 'Gemini CLI', 'cli-missing'),
    runtime('goose', 'goose', 'cli-missing'),
  ];
  folder.file = { codex: 'ready', 'claude-code': 'missing' };
  folder.entry = ENTRY;
  folder.lastReadAt = null;
  folder.readAgain.mockClear();
  landing.tab = 'agents';
  detection.calls = 0;
  detection.probes = 0;
  Element.prototype.scrollIntoView = vi.fn();
});

it('finds a program installed meanwhile as the person comes back, with no word of a wait and no sign-in asked for nothing', async () => {
  detection.list = [runtime('claude-acp', 'Claude Agent', 'cli-missing'), runtime('codex-acp', 'Codex', 'ready')];
  await renderPage();
  expect(await plateOf('claude-acp')).toHaveTextContent(ko.agents.chat.next.installGuide.body);
  const comeBack = () => act(async () => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); });
  await waitFor(() => expect(detection.probes).toBe(1));
  const asked = () => [detection.calls, detection.probes];
  const now = vi.spyOn(Date, 'now');
  const start = Date.now();
  try {
    await comeBack();
    expect(asked(), 'one look at the disk, for both events').toEqual([3, 1]);
    now.mockReturnValue(start + 5_000);
    await comeBack();
    expect(asked(), 'within ten seconds').toEqual([3, 1]);
    detection.list = [runtime('claude-acp', 'Claude Agent', 'ready'), runtime('codex-acp', 'Codex', 'ready')];
    now.mockReturnValue(start + 11_000);
    const words = new Set<boolean>();
    const find = screen.getByTestId('agents-find-again');
    const watch = new MutationObserver(() => words.add(find.getAttribute('aria-busy') === 'true'));
    watch.observe(find, { attributes: true, subtree: true });
    await comeBack();
    await waitFor(async () => expect(await plateOf('claude-acp')).not.toHaveTextContent(ko.agents.chat.next.installGuide.body));
    watch.disconnect();
    expect(asked()).toEqual([5, 2]);
    expect(words.has(true), 'nobody pressed').toBe(false);
    now.mockReturnValue(start + 60_000);
    await comeBack();
    expect(asked(), 'none is missing').toEqual([5, 2]);
  } finally {
    now.mockRestore();
  }
});

const plateOf = (id: string) => screen.findByTestId(`agents-plate-${id}`);

async function openMcpTab() {
  fireEvent.click(await screen.findByRole('tab', { name: ko.agents.workspace.mcp }));
  return screen.findByTestId('agents-mcp');
}

it('keeps the tab a link opened when the rail is pressed on this screen', async () => {
  window.history.replaceState(null, '', '/ko/agents/?tab=models');
  const { router } = await renderPage();
  await act(() => router.navigate({ to: '.', search: { focus: 'main' } } as never));
  expect(await screen.findByTestId('model-connections')).toBeInTheDocument();
  expect(new URLSearchParams(window.location.search).get('tab')).toBe('models');
  await act(() => router.navigate({ to: '.', search: {} } as never));
  expect(screen.getByRole('tab', { name: ko.agents.workspace.agents })).toHaveAttribute('aria-selected', 'true');
});

it('opens the tab the plain address means while the rail press is still in the address', async () => {
  window.history.replaceState(null, '', '/ko/agents/?tab=models');
  const { router } = await renderPage();
  await act(() => router.navigate({ to: '.', search: { focus: 'main' } } as never));
  fireEvent.click(screen.getByRole('tab', { name: ko.agents.workspace.agents }));
  expect(screen.getByRole('tab', { name: ko.agents.workspace.agents })).toHaveAttribute('aria-selected', 'true');
});

describe('chat agents tab', () => {
  it('gives each agent a chat opens for a place of its own, and lists every other one without a press', async () => {
    await renderPage();
    await plateOf('claude-acp');
    const plates = () => screen.getAllByTestId(/^agents-plate-/).map((plate) => plate.getAttribute('data-testid'));
    expect(plates()).toEqual(['agents-plate-claude-acp', 'agents-plate-codex-acp']);
    expect(screen.getByRole('heading', { name: '다른 에이전트 3개' })).toBeInTheDocument();
    expect(within(screen.getByTestId('agents-not-here')).getAllByRole('button').map((row) => row.getAttribute('data-testid'))).toEqual(['agents-chat-row-cursor', 'agents-chat-row-gemini', 'agents-chat-row-goose', 'agents-chat-row-unlisted']);
    // The chat is Claude's, not the terminal program's, so its plate does not wear that program's name.
    expect(within(await plateOf('claude-acp')).getByRole('heading', { level: 2 })).toHaveTextContent(/^Claude$/);
  });

  it('with none of them on this computer, says so, leads to the guide of the maker, and shows the other agents at once', async () => {
    detection.list = [runtime('claude-acp', 'Claude Agent', 'cli-missing'), runtime('codex-acp', 'Codex', 'cli-missing'), runtime('goose', 'goose', 'ready')];
    await renderPage();
    expect(await screen.findByTestId('agents-chat-empty')).toHaveTextContent(ko.agents.chat.empty.title);
    expect(screen.getByTestId('agents-install-claude')).toBeInTheDocument();
    expect(screen.queryByTestId('agents-chat-state'), 'a chat comes with the program').toBeNull();
    expect(within(screen.getByTestId('agents-here')).getByText(ko.agents.chat.terminalOnly)).toBeInTheDocument();
  });

  it('narrows every agent to a name typed, and says when none has it', async () => {
    detection.list.push(runtime('amp', 'Amp', 'cli-missing'));
    await renderPage();
    const claude = await plateOf('claude-acp');
    fireEvent.change(screen.getByTestId('agents-shelf-search'), { target: { value: 'goo' } });
    expect(screen.getByTestId('agents-chat-row-goose')).toBeInTheDocument();
    expect(screen.queryByTestId('agents-chat-row-amp')).toBeNull();
    expect(claude).not.toBeVisible();
    fireEvent.change(screen.getByTestId('agents-shelf-search'), { target: { value: 'nobody' } });
    expect(screen.getByText(ko.agents.board.shelf.none.replace('{query}', 'nobody'))).toBeInTheDocument();
    // One the list does not hold can still be connected.
    expect(screen.getByTestId('agents-chat-row-unlisted')).toBeInTheDocument();
  });

  it('gives a signed-in agent one primary press', async () => {
    await renderPage();
    const claude = await plateOf('claude-acp');
    expect(claude.querySelectorAll('[data-primary-action]')).toHaveLength(1);
    expect(within(claude).getByRole('button', { name: ko.agents.board.chatAction.chatName.replace('{agent}', 'Claude') })).toBeInTheDocument();
  });

  it('keeps the English line of the registry for the details of an agent nobody knows by name', async () => {
    detection.list = [runtime('codex-acp', 'Codex', 'ready', { description: 'OpenAI Codex CLI' }), runtime('goose', 'goose', 'cli-missing', { description: 'An extensible agent' })];
    await renderPage();
    expect(await plateOf('codex-acp')).not.toHaveTextContent('OpenAI Codex CLI');
    fireEvent.click(screen.getByTestId('agents-chat-row-goose'));
    fireEvent.click(await screen.findByTestId('agents-connect-details'));
    const details = await screen.findByTestId('agents-details');
    expect(details).toHaveTextContent('An extensible agent');
    expect(within(details).getByTestId('agents-chat-facts')).toHaveTextContent(ko.agents.chat.facts.notFound);
  });

  it('gives Codex the terminal command its sign-in needs, and no chat before it', async () => {
    detection.list = [runtime('codex-acp', 'Codex', 'login-needed')];
    await renderPage();
    const codex = await plateOf('codex-acp');
    expect(codex).toHaveTextContent(ko.agents.accounts.signedOut);
    expect(codex).toHaveTextContent('codex login');
    expect(within(codex).getByRole('button', { name: ko.agents.chat.copyCommandName.replace('{command}', 'codex login') })).toBeInTheDocument();
    expect(within(codex).queryByTestId('app-settings-runtime-chat-codex-acp')).toBeNull();
  });

  it('gives an agent on this computer without a chat its reason, no chat press, and the entry for its own settings', async () => {
    detection.list = [runtime('gemini', 'Gemini CLI', 'ready')];
    await renderPage();
    fireEvent.click(await screen.findByTestId('agents-chat-row-gemini'));
    const sheet = await screen.findByTestId('agents-connect');
    expect(sheet).toHaveTextContent(ko.agents.chat.noChat);
    expect(screen.queryByTestId('app-settings-runtime-chat-gemini')).toBeNull();
    expect(within(sheet).getByTestId('agents-connect-install')).toHaveAttribute('data-install', 'here');
    expect(within(sheet).getByTestId('agents-connect-entry')).toHaveTextContent('{}');
    expect(sheet.querySelectorAll('[data-primary-action]')).toHaveLength(1);
  });

  describe('installing an agent Atlas can install', () => {
    const grok = (state: AgentRuntimeStatus['state']) => runtime('grok-build', 'Grok Build', state, { installable: true, cliInApp: state === 'ready', cliPath: state === 'ready' ? '/Application Support/bin/grok' : null });
    beforeEach(() => {
      installing.last = {};
      installing.node.mockReset().mockResolvedValue([]);
      installing.program.mockReset().mockResolvedValue([]);
      detection.list = [runtime('claude-acp', 'Claude Agent', 'ready'), grok('cli-missing')];
    });
    const openSheet = async () => {
      fireEvent.click(await screen.findByTestId('agents-chat-row-grok-build'));
      return screen.findByTestId('agents-connect');
    };

    /** The press waits for the command it runs to be on screen. */
    const press = async (sheet: HTMLElement) => {
      await within(sheet).findByTestId('agents-connect-plan');
      fireEvent.click(within(sheet).getByTestId('agents-connect-install-press'));
    };

    it('shows the command first, runs it once on the press, and moves the agent to the ones that are here', async () => {
      let end: () => void = () => undefined;
      installing.program.mockImplementation(() => new Promise<unknown[]>((resolve) => { end = () => resolve([]); }));
      await renderPage();
      const sheet = await openSheet();
      expect(await within(sheet).findByTestId('agents-connect-plan')).toHaveTextContent('npm install grok-build');
      expect(installing.program).not.toHaveBeenCalled();
      fireEvent.click(within(sheet).getByTestId('agents-connect-install-press'));
      expect(within(sheet).queryByTestId('agents-connect-install-press')).toBeNull();
      expect(screen.getByTestId('agents-chat-row-grok-build')).toHaveTextContent(ko.agents.chat.cell.installing);
      detection.list = [runtime('claude-acp', 'Claude Agent', 'ready'), grok('ready')];
      end();
      expect(await within(sheet).findByTestId('agents-connect-path')).toHaveTextContent('"/Application Support/bin/grok"');
      expect(installing.program).toHaveBeenCalledTimes(1);
      expect(within(screen.getByTestId('agents-here')).getByTestId('agents-chat-row-grok-build')).toBeInTheDocument();
      fireEvent.click(within(sheet).getByTestId('agents-connect-close'));
      await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('agents-chat-row-grok-build')));
    });

    it('says why one stopped, on the sheet and its cell, until the person looks for agents again', async () => {
      installing.program.mockRejectedValue('npm error ENOTFOUND');
      await renderPage();
      const sheet = await openSheet();
      await press(sheet);
      expect(await within(sheet).findByTestId('agents-connect-why')).toHaveTextContent('npm error ENOTFOUND');
      expect(screen.getByTestId('agents-chat-row-grok-build')).toHaveTextContent(ko.agents.chat.cell.failed);
      fireEvent.click(within(sheet).getByTestId('agents-connect-close'));
      fireEvent.click(screen.getByTestId('agents-find-again'));
      await waitFor(() => expect(screen.getByTestId('agents-chat-row-grok-build')).not.toHaveTextContent(ko.agents.chat.cell.failed));
    });

    it('without npm shows how it gets Node.js, and only then gets it and goes on', async () => {
      installing.program.mockRejectedValueOnce('npm-missing');
      await renderPage();
      const sheet = await openSheet();
      await press(sheet);
      expect(await within(sheet).findByText(ko.agents.chat.connect.needsNode)).toBeInTheDocument();
      expect(await within(sheet).findByText('curl node')).toBeInTheDocument();
      expect(installing.node).not.toHaveBeenCalled();
      expect(screen.getByTestId('agents-chat-row-grok-build')).not.toHaveTextContent(ko.agents.chat.cell.failed);
      fireEvent.click(within(sheet).getByTestId('agents-connect-install-press'));
      await waitFor(() => expect(installing.program).toHaveBeenCalledTimes(2));
      expect(installing.node).toHaveBeenCalledTimes(1);
    });

    it('shows one that went on while the page was away', async () => {
      installing.last = { 'grok-build': { runtimeId: 'grok-build', job: 'cli', stage: 'installing' } };
      await renderPage();
      await waitFor(() => expect(screen.getByTestId('agents-chat-row-grok-build')).toHaveTextContent(ko.agents.chat.cell.installing));
    });
  });

});

describe('MCP tab', () => {
  it('lists every MCP config target in order', async () => {
    await renderPage();
    const mcp = await openMcpTab();
    expect([...mcp.querySelectorAll('[data-agent-row]')].map((row) => row.getAttribute('data-agent-row'))).toEqual([
      'claude-code',
      'codex',
      'cursor',
      'antigravity',
    ]);
    expect(screen.getByTestId('agents-row-codex')).toHaveAttribute('data-path-state', 'open');
  });

  it('never reads an uninstalled agent whose config file holds the entry as connected', async () => {
    detection.list = [runtime('claude-acp', 'Claude Agent', 'cli-missing'), runtime('codex-acp', 'Codex', 'cli-missing')];
    folder.file = { codex: 'ready', 'claude-code': 'ready' };
    await renderPage();
    await openMcpTab();
    for (const id of ['claude-code', 'codex']) {
      fireEvent.click(screen.getByTestId(`agents-row-${id}`));
      const lane = await screen.findByTestId(`agents-lane-mcp-${id}`);
      expect(lane).toHaveAttribute('data-path-state', 'ready');
      expect(lane).toHaveTextContent(ko.agents.board.mcp.written.split('{agent}')[1]!.trim());
    }
  });

  it('says a written config waits for the agent to be installed, not for a restart', async () => {
    detection.list = [runtime('claude-acp', 'Claude Agent', 'cli-missing')];
    folder.file = { 'claude-code': 'ready' };
    await renderPage();
    const mcp = await openMcpTab();
    expect(within(mcp).getByTestId('agents-row-claude-code')).toHaveTextContent('적어 둠 · Claude Code 설치하면 연결돼요');
  });

  it("offers Disconnect only for the .mcp.json that holds this folder's entry", async () => {
    folder.file = { codex: 'ready', 'claude-code': 'ready' };
    await renderPage();
    await openMcpTab();
    fireEvent.click(screen.getByTestId('agents-row-claude-code'));
    fireEvent.click(screen.getByRole('button', { name: '연결 끊기' }));
    expect(folder.disconnect).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('agents-row-codex'));
    expect(screen.queryByRole('button', { name: '연결 끊기' })).not.toBeInTheDocument();
  });

  it.each([
    ['other servers', { alone: false }, '그 항목만 빼고', true],
    ['nothing else', { alone: true }, '파일도 지워요', true],
    ['an entry edited by hand', { edited: true }, '직접 고쳤거나', true],
    ['the entry twice', { blocked: 'mcp-entry-twice' as const }, '두 번 적혀', false],
    ['the text of another file, as a link', { blocked: 'mcp-file-linked' as const }, '링크', false],
  ])('shows the entry on disk and what a press takes when the file holds %s', async (_what, change, said, offered) => {
    folder.file = { 'claude-code': 'ready' };
    folder.entry = { ...ENTRY, ...change };
    await renderPage();
    await openMcpTab();
    fireEvent.click(screen.getByTestId('agents-row-claude-code'));
    const lane = screen.getByTestId('agents-lane-mcp-claude-code');
    expect(within(lane).getByTestId('agents-mcp-entry')).toHaveTextContent(ENTRY.shown);
    expect(lane).toHaveTextContent(said);
    expect(within(lane).queryAllByRole('button', { name: '연결 끊기' })).toHaveLength(offered ? 1 : 0);
  });

  it('says a config with only other servers lacks this entry, and never offers to write over it', async () => {
    folder.file = { 'claude-code': 'noEntry' };
    await renderPage();
    await openMcpTab();
    fireEvent.click(screen.getByTestId('agents-row-claude-code'));
    const lane = screen.getByTestId('agents-lane-mcp-claude-code');
    expect(lane).toHaveTextContent('이 폴더의 항목 없음');
    expect(lane).toHaveTextContent('덮어쓰지 않아요');
    expect(within(lane).queryByRole('button', { name: /^Claude Code 연결/ })).not.toBeInTheDocument();
  });

  it('says the same of a Codex config, whose entry goes at the end of the file', async () => {
    folder.file = { codex: 'noEntry' };
    await renderPage();
    await openMcpTab();
    fireEvent.click(screen.getByTestId('agents-row-codex'));
    const lane = screen.getByTestId('agents-lane-mcp-codex');
    expect(lane).toHaveTextContent('이 폴더의 항목 없음');
    expect(lane).toHaveTextContent('파일 맨 끝에 넣으세요');
    expect(lane).not.toHaveTextContent('mcpServers');
  });

  it('never dates a read ahead of its own clock, and reads again when asked', async () => {
    folder.lastReadAt = Date.now() + 40_000;
    await renderPage();
    await openMcpTab();
    expect(screen.getByTestId('agents-folder-server')).toHaveTextContent('방금');
    expect(screen.getByTestId('agents-folder-server')).not.toHaveTextContent('후');
    const calls = detection.calls;
    fireEvent.click(screen.getByRole('button', { name: ko.agents.board.server.checkAgain }));
    expect(folder.readAgain).toHaveBeenCalledTimes(1);
    expect(detection.calls).toBe(calls + 1);
  });

  it('hands Cursor and Antigravity a config to copy and never a Connect press', async () => {
    await renderPage();
    await openMcpTab();
    for (const id of ['cursor', 'antigravity']) {
      fireEvent.click(screen.getByTestId(`agents-row-${id}`));
      const lane = await screen.findByTestId(`agents-lane-mcp-${id}`);
      expect(lane).toHaveAttribute('data-path-state', 'ready');
      expect(within(lane).getByTestId(`agents-lane-mcp-${id}-copy-config`)).toHaveTextContent(ko.agents.board.mcpAction.copyConfig);
      expect(within(lane).queryByRole('button', { name: new RegExp(ko.agents.board.mcpAction.connect) })).toBeNull();
    }
  });

  it('names the connect press by its agent and the file it writes', async () => {
    await renderPage();
    await openMcpTab();
    expect(
      screen.getByRole('button', {
        name: ko.agents.board.mcpAction.connectName.replace('{agent}', 'Claude Code').replace('{path}', '.mcp.json'),
      }),
    ).toHaveAttribute('data-primary-action');
  });

  it('says beside the server what it does and does not do', async () => {
    await renderPage();
    await openMcpTab();
    expect(screen.getByTestId('agent-connect-server-line')).toHaveTextContent(ko.agentConnect.serverLine);
  });
});

describe('three tabs, one at a time', () => {
  it('orders the tabs chat agents, MCP, models', async () => {
    await renderPage();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      ko.agents.workspace.agents,
      ko.agents.workspace.mcp,
      ko.agents.workspace.models,
    ]);
  });

  it('opens the MCP tab for a ?tab=mcp link', async () => {
    window.history.replaceState(null, '', '/ko/agents/?tab=mcp');
    await renderPage();
    expect(screen.getByRole('tab', { name: ko.agents.workspace.mcp })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByTestId('agents-mcp')).toBeInTheDocument();
  });

  it('lands a plain address on MCP for a folder no agent reads yet, and writes ?tab=agents to leave it', async () => {
    landing.tab = 'mcp';
    await renderPage();
    expect(screen.getByRole('tab', { name: ko.agents.workspace.mcp })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByTestId('agents-mcp')).toBeInTheDocument();
    expect(screen.getByText(ko.agents.mcp.lede)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: ko.agents.workspace.agents }));
    expect(await screen.findByTestId('agents-chat')).toBeInTheDocument();
    expect(window.location.search).toBe('?tab=agents');
  });

  it('asks detection nothing while the models tab is open', async () => {
    window.history.replaceState(null, '', '/ko/agents/?tab=models');
    await renderPage();
    expect(await screen.findByTestId('model-connections')).toBeInTheDocument();
    expect(detection.calls).toBe(0);
  });

  it('writes ?tab=models when the models tab is clicked and drops the landing keys', async () => {
    window.history.replaceState(null, '', '/ko/agents/?tab=mcp&mcp=connectors&install=abc');
    await renderPage();
    fireEvent.click(screen.getByRole('tab', { name: ko.agents.workspace.models }));
    expect(await screen.findByTestId('model-connections')).toBeInTheDocument();
    expect(window.location.search).toBe('?tab=models');
    expect(screen.getByText(ko.agents.models.lede)).toBeInTheDocument();
    expect(screen.queryByTestId('agents-mcp')).toBeNull();
  });

  it('owns the <main> landmark, focusable for skip to content', async () => {
    await renderPage();
    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main');
    expect(main).toHaveAttribute('tabindex', '-1');
  });
});
