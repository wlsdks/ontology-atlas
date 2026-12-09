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
  AgentSetupSection: ({ checkOnlyLabel }: { checkOnlyLabel?: string }) => <button type="button">{checkOnlyLabel}</button>,
  buildMcpFirstCallsPacket: () => 'packet',
}));

vi.mock('@/features/mcp-connectors', () => ({
  useVaultConnectors: () => ({ status: 'ready', connectors: [] }),
  ConnectorsPanel: () => <div data-testid="connectors-panel" />,
}));

vi.mock('@/features/acp-doctor', () => ({
  useAgentDoctor: () => ({ result: null, scan: vi.fn(), scanning: false, signIn: vi.fn(), signingIn: false }),
}));

vi.mock('@/features/docs-vault-local', () => ({ OpenVaultCta: () => <button type="button">open</button> }));

const detection = vi.hoisted(() => ({ list: [] as AcpRuntimeStatus[] }));
vi.mock('@/shared/lib/agent-chat/tauri-acp', () => ({
  detectAcpRuntimes: () => Promise.resolve(detection.list),
}));

const folder = vi.hoisted(() => ({ file: {} as Record<string, McpFacts['file']> }));
vi.mock('../model/use-folder-mcp', () => ({
  useFolderMcp: () => ({
    mcpFactsOf: (client: { id: string; files: readonly string[] }): McpFacts => ({
      path: client.files[0]!,
      file: folder.file[client.id] ?? null,
      wroteHere: false,
      folderOpen: true,
      server: 'ready',
    }),
    feedback: {},
    connect: vi.fn(),
    copyFix: vi.fn(),
    folderOpen: true,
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
    expect(within(shelf).getByTestId('agents-shelf-chip-gemini')).toBeInTheDocument();
    expect(within(board).queryByText('Gemini CLI')).toBeNull();
  });

  it('counts only solid wires as reaching the folder, so an agent that must be installed never reads as connected', async () => {
    await renderPage();
    const reach = await screen.findByTestId('agents-folder-reach');
    expect(reach).toHaveAttribute('data-count', '2');
    expect(screen.getByTestId('agents-lane-chat-cursor')).toHaveAttribute('data-path-state', 'install');
    expect(screen.getByTestId('agents-lane-mcp-codex')).toHaveAttribute('data-path-state', 'open');
  });

  it('has exactly one primary button, the first chat that opens now', async () => {
    await renderPage();
    await screen.findByTestId('agents-board');
    const primaries = document.querySelectorAll('[data-primary-action]');
    expect(primaries).toHaveLength(1);
    expect(primaries[0]).toHaveAttribute('data-testid', 'app-settings-runtime-chat-claude-acp');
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
