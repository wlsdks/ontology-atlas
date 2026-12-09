import { fireEvent, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import ko from '../../../../messages/ko.json';
import type { AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';
import { agentsSearch } from '@/shared/lib/navigation/screen-searches';
import { renderScreenInRouter } from '@/tests/helpers/app-router';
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
  useVaultConnectors: () => ({ status: 'ready', connectors: [] }),
  ConnectorsPanel: () => <div data-testid="connectors-panel" />,
}));

const doctor = vi.hoisted(() => ({ scan: vi.fn() }));
vi.mock('@/features/acp-doctor', () => ({
  useAgentDoctor: (runtimeId: string) => ({
    result: null,
    scan: doctor.scan,
    scanning: false,
    signIn: vi.fn(),
    signingIn: false,
    scanButton: <button type="button" data-testid={`doctor-scan-${runtimeId}`} />,
  }),
}));

vi.mock('@/features/docs-vault-local', () => ({ OpenVaultCta: () => <button type="button">open</button> }));

const detection = vi.hoisted(() => ({ list: [] as AcpRuntimeStatus[], calls: 0 }));
vi.mock('@/shared/lib/agent-chat/tauri-acp', () => ({
  detectAcpRuntimes: () => {
    detection.calls += 1;
    return Promise.resolve(detection.list);
  },
}));

const folder = vi.hoisted(() => ({ file: {} as Record<string, McpFacts['file']> }));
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
    copyFix: vi.fn(),
    copyConfig: vi.fn(),
    folderName: 'atlas-vault',
    handle: { name: 'atlas-vault' },
    lastReadAt: null,
    server: { pending: false, launch: {}, reason: null },
  }),
}));

function runtime(id: string, label: string, state: AcpRuntimeStatus['state'], extra: Partial<AcpRuntimeStatus> = {}): AcpRuntimeStatus {
  return {
    id, label, description: '', website: `https://example.test/${id}`, license: null, verified: true, icon: null, brandInk: null,
    launchKind: 'npx', state, cliPath: null, adapterPath: null, adapterPackage: null, isolated: true, installable: false, ...extra,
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
    runtime('codex-acp', 'Codex', 'ready', { isolated: false }),
    runtime('cursor', 'Cursor', 'cli-missing'),
    runtime('gemini', 'Gemini CLI', 'cli-missing'),
    runtime('goose', 'goose', 'cli-missing'),
  ];
  folder.file = { codex: 'ready', 'claude-code': 'missing' };
  detection.calls = 0;
  doctor.scan.mockClear();
});

describe('agents board', () => {
  it('draws one row per agent that can reach the folder and shelves the rest', async () => {
    await renderPage();
    const board = await screen.findByTestId('agents-board');
    expect(within(board).getAllByRole('listitem').map((row) => row.getAttribute('data-testid'))).toEqual([
      'agents-row-claude-code',
      'agents-row-codex',
      'agents-row-cursor',
      'agents-row-antigravity',
    ]);
    const shelf = screen.getByTestId('agents-shelf');
    expect(within(board).queryByText('Gemini CLI')).toBeNull();
    // The shelf is one search: its agents show only as the results of a name typed.
    expect(within(shelf).queryByTestId('agents-shelf-chip-gemini')).toBeNull();
    fireEvent.change(within(shelf).getByTestId('agents-shelf-search'), { target: { value: 'gem' } });
    expect(within(shelf).getByTestId('agents-shelf-chip-gemini')).toBeInTheDocument();
    expect(within(shelf).queryByTestId('agents-shelf-chip-goose')).toBeNull();
  });

  it('counts only solid wires as reaching the folder, so an agent that must be installed never reads as connected', async () => {
    await renderPage();
    const reach = await screen.findByTestId('agents-folder-reach');
    expect(reach).toHaveAttribute('data-count', '2');
    expect(screen.getByTestId('agents-lane-chat-cursor')).toHaveAttribute('data-path-state', 'install');
    expect(screen.getByTestId('agents-lane-mcp-codex')).toHaveAttribute('data-path-state', 'open');
  });

  it('never counts an uninstalled agent whose config file holds the entry as reaching the folder', async () => {
    detection.list = [runtime('claude-acp', 'Claude Agent', 'cli-missing'), runtime('codex-acp', 'Codex', 'cli-missing')];
    folder.file = { codex: 'ready', 'claude-code': 'ready' };
    await renderPage();
    const reach = await screen.findByTestId('agents-folder-reach');
    await screen.findByText(ko.agents.board.chat.install, { selector: '[data-testid="agents-lane-chat-codex"] span' });
    expect(reach).toHaveAttribute('data-count', '0');
    for (const id of ['claude-code', 'codex']) {
      expect(screen.getByTestId(`agents-lane-mcp-${id}`)).toHaveAttribute('data-path-state', 'ready');
      expect(screen.getByTestId(`agents-lane-mcp-${id}`)).toHaveTextContent(ko.agents.board.mcp.written);
    }
    expect(screen.getByTestId('agents-lane-mcp-codex')).not.toHaveTextContent(ko.agents.board.mcp.connected);
  });

  it('hands Cursor and Antigravity a config to copy and never a Connect press', async () => {
    await renderPage();
    for (const id of ['cursor', 'antigravity']) {
      const lane = await screen.findByTestId(`agents-lane-mcp-${id}`);
      expect(lane).toHaveAttribute('data-path-state', 'ready');
      expect(within(lane).getByRole('button')).toHaveTextContent(ko.agents.board.mcpAction.copyConfig);
    }
  });

  it('offers the connection check on rows the app launches itself, and sends a missing Node.js to it', async () => {
    detection.list = [runtime('claude-acp', 'Claude Agent', 'ready'), runtime('codex-acp', 'Codex', 'node-missing')];
    await renderPage();
    expect(await screen.findByTestId('doctor-scan-claude-acp')).toBeInTheDocument();
    const codex = screen.getByTestId('agents-lane-chat-codex');
    expect(codex).toHaveTextContent(ko.agents.board.chat.needsNode);
    expect(codex.querySelector('a[href*="nodejs.org"]')).toBeNull();
    fireEvent.click(within(codex).getByRole('button', { name: ko.agents.board.chatAction.check }));
    expect(doctor.scan).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('doctor-scan-cursor')).toBeNull();
  });

  it('names the press by its agent and the file it writes', async () => {
    await renderPage();
    expect(await screen.findByRole('button', { name: ko.agents.board.chatAction.chatName.replace('{agent}', 'Claude Code') })).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: ko.agents.board.mcpAction.connectName.replace('{agent}', 'Claude Code').replace('{path}', '.mcp.json'),
      }),
    ).toBeInTheDocument();
  });

  it('says beside the MCP column what the server does and does not do', async () => {
    await renderPage();
    expect(await screen.findByTestId('agent-connect-server-line')).toHaveTextContent(ko.agentConnect.serverLine);
  });

  it('gives each row one primary button at most, its main action, and keeps the rest quiet', async () => {
    await renderPage();
    const board = await screen.findByTestId('agents-board');
    for (const row of within(board).getAllByRole('listitem')) {
      expect(row.querySelectorAll('[data-primary-action]').length).toBeLessThanOrEqual(1);
    }
    const claude = screen.getByTestId('agents-row-claude-code');
    expect(claude.querySelector('[data-primary-action]')).toHaveAttribute('data-testid', 'app-settings-runtime-chat-claude-acp');
    const connect = within(claude).getByRole('button', {
      name: ko.agents.board.mcpAction.connectName.replace('{agent}', 'Claude Code').replace('{path}', '.mcp.json'),
    });
    expect(connect).not.toHaveAttribute('data-primary-action');
    expect(connect.className).toContain('border-transparent');
  });

  it('gives a ready but unguarded runtime the bar and its reason, and no chat button', async () => {
    detection.list = [runtime('claude-acp', 'Claude Agent', 'ready', { isolated: false })];
    await renderPage();
    const lane = await screen.findByTestId('agents-lane-chat-claude-code');
    expect(lane).toHaveAttribute('data-path-state', 'none');
    expect(lane).toHaveTextContent(ko.agents.board.chat.noInAppChat);
    expect(screen.queryByTestId('app-settings-runtime-chat-claude-acp')).toBeNull();
  });

  it('names each row with both of its states for assistive tech', async () => {
    await renderPage();
    const row = await screen.findByTestId('agents-row-claude-code');
    expect(row).toHaveAccessibleName(
      ko.agents.board.rowName
        .replace('{name}', 'Claude Code')
        .replace('{chat}', ko.agents.board.chat.ready)
        .replace('{mcp}', `.mcp.json ${ko.agents.board.mcp.missing}`),
    );
  });
});

describe('two tabs, one at a time', () => {
  it('orders the tabs agents, models', async () => {
    await renderPage();
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([ko.agents.workspace.agents, ko.agents.workspace.models]);
  });

  it('opens the board for an old ?tab=mcp link', async () => {
    window.history.replaceState(null, '', '/ko/agents/?tab=mcp');
    await renderPage();
    expect(screen.getByRole('tab', { name: ko.agents.workspace.agents })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByTestId('agents-board')).toBeInTheDocument();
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
    expect(screen.queryByTestId('agents-board')).toBeNull();
  });

  it('owns the <main> landmark with the lede as the body first line', async () => {
    await renderPage();
    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main');
    expect(main).toHaveAttribute('tabindex', '-1');
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading.closest('[data-page-header-row]')!.contains(screen.getByText(ko.agents.lede))).toBe(false);
  });
});
