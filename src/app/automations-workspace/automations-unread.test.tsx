import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../messages/en.json';

/**
 * Automations over the app-wide clock and the open folder's own files: a service that waits here, a
 * list, a history or a sign-in check that could not be read is never said to be absent.
 */

const env = vi.hoisted(() => ({
  files: {} as Record<string, string | Error>,
  detect: vi.fn(),
  vault: null as unknown,
}));
vi.mock('@/entities/vault-session', async (importOriginal) => {
  const readVault = () => env.vault;
  return {
    ...(await importOriginal<object>()),
    useLocalVault: readVault, useLocalVaultState: readVault, useLocalVaultActions: readVault,
    useVaultSessionIdentityScope: () => 'folder',
    useAgentServer: () => ({ launch: { command: '/Applications/Ontology Atlas.app/mcp', args: [] } }),
  };
});
vi.mock('@/features/acp-session', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useAcpSession: () => ({ status: 'idle', events: [], start: vi.fn(), send: vi.fn(), cancel: vi.fn(), stop: vi.fn() }),
}));
vi.mock('@/shared/lib/agent-chat/tauri-acp', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  detectAcpRuntimes: env.detect,
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getTauriVaultRootPath: () => '/vault',
}));
vi.mock('@/views/organization', () => ({ useOrganizationFolderOpen: () => 'codebase' }));
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const { navigateRecorder } = await import('@/tests/helpers/navigate-recorder');
  return { ...(await importOriginal<object>()), useNavigate: () => navigateRecorder({ push: vi.fn() }) };
});

import { LibraryRoundsProvider } from '@/views/library';
import { AutomationsWorkspace } from './index';

const notFound = () => Object.assign(new Error('missing'), { name: 'NotFoundError' });
const denied = () => Object.assign(new Error('permission denied'), { name: 'NotAllowedError' });

/** The open folder, with `env.files` as its `.ontology-atlas`; a file given as an error cannot be read. */
const folder = {
  name: 'vault',
  entries: async function* () { /* no folders */ },
  getDirectoryHandle: async () => ({
    getFileHandle: async (name: string) => {
      const held = env.files[name];
      if (held === undefined) throw notFound();
      return { getFile: async () => { if (held instanceof Error) throw held; return { text: async () => held, arrayBuffer: async () => new TextEncoder().encode(held).buffer, lastModified: 1 }; } };
    },
  }),
} as unknown as FileSystemDirectoryHandle;

const SLACK = JSON.stringify({ version: 1, connectors: [{ id: 'c1', name: 'slack', transport: 'stdio', command: '/usr/local/bin/slack-mcp', args: [], enabled: true }] });
const ROUND = JSON.stringify({ v: 1, rounds: [{
  id: 'docs', kind: 'consistency', name: 'Pages match sources', enabled: true, onStale: 'mark', cadence: { every: 'hour' },
  createdAt: '2026-09-25T00:00:00Z', nextDueAt: '2099-01-01T00:00:00Z', places: [{ kind: 'vault', paths: [] }],
}] });
const READY_CLAUDE = { id: 'claude-acp', label: 'Claude', state: 'ready', verified: true, isolated: true };
const NO_SERVICE = en.library.rounds.sheet.addNoConnector;

async function openAutomations(kind: 'documents' | 'ontology') {
  render(
    <IntlProvider locale="en" messages={en} timeZone="UTC">
      <LibraryRoundsProvider><AutomationsWorkspace search={{ kind }} /></LibraryRoundsProvider>
    </IntlProvider>,
  );
  await vi.waitFor(() => expect(screen.getByTestId('automations')).toHaveAttribute('data-automations-state', 'ready'));
  await act(async () => {});
}

async function chooseImport() {
  await openAutomations('documents');
  fireEvent.click(screen.getAllByText(en.automations.builder.new)[0]!);
  fireEvent.click(screen.getByTestId('automation-change-block'));
  fireEvent.click(screen.getByTestId('automation-pick-importService'));
}

beforeEach(() => {
  window.localStorage.clear();
  env.files = { 'rounds.json': ROUND };
  env.detect.mockReset().mockResolvedValue([READY_CLAUDE]);
  env.vault = { status: 'loaded', handle: folder, manifest: { docs: [], sources: [] }, agentConfigStatus: null };
});

describe('the services an import can use', () => {
  it('says no service is connected only when the folder lists none', async () => {
    await chooseImport();
    expect(screen.getByText(NO_SERVICE)).toBeInTheDocument();
  });

  it('does not call a service that waits to be allowed on this computer absent', async () => {
    env.files['connectors.json'] = SLACK;
    await chooseImport();
    expect(screen.queryByText(NO_SERVICE)).not.toBeInTheDocument();
    expect(screen.getByTestId('automation-inset')).toHaveTextContent(/slack/i);
  });

  it.each([['damaged', '{"version":1,"conn'], ['not readable', denied()]])('does not call a list that is %s an empty one', async (_how, held) => {
    env.files['connectors.json'] = held;
    await chooseImport();
    expect(screen.queryByText(NO_SERVICE)).not.toBeInTheDocument();
  });
});

describe('whether an agent can take the run', () => {
  const noAgent = en.automations.builder.noAgent;
  async function chooseReview() {
    await openAutomations('ontology');
    fireEvent.click(screen.getAllByText(en.automations.builder.new)[0]!);
  }

  it('does not say no agent is ready while the sign-in check runs', async () => {
    env.detect.mockImplementation((options?: { probeLogin?: boolean }) =>
      options?.probeLogin ? new Promise(() => {}) : Promise.resolve([{ ...READY_CLAUDE, state: 'login-unknown' }]));
    await chooseReview();
    expect(screen.queryByText(noAgent)).not.toBeInTheDocument();
  });

  it('does not say no agent is ready after the check failed', async () => {
    env.detect.mockImplementation((options?: { probeLogin?: boolean }) =>
      options?.probeLogin ? Promise.reject(new Error('probe failed')) : Promise.resolve([{ ...READY_CLAUDE, state: 'login-unknown' }]));
    await chooseReview();
    expect(screen.queryByText(noAgent)).not.toBeInTheDocument();
  });

  it('says it once the check found no signed-in agent', async () => {
    env.detect.mockResolvedValue([{ ...READY_CLAUDE, state: 'login-needed' }]);
    await chooseReview();
    expect(await screen.findByText(noAgent)).toBeInTheDocument();
  });
});

describe('the runs of a schedule', () => {
  it('says there were none only when the record holds none', async () => {
    await openAutomations('documents');
    expect(screen.getByTestId('automation-docs')).toHaveTextContent(en.automations.noRuns);
  });

  it('does not say there were none when their record could not be read', async () => {
    env.files['rounds-ledger.jsonl'] = denied();
    await openAutomations('documents');
    expect(screen.getByTestId('automations')).not.toHaveTextContent(en.automations.noRuns);
  });
});
