import { renderHook } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, expect, it, vi } from 'vitest';

import { AGENT_CLIENTS, type AgentClientId } from '@/entities/vault-session';
import { noteOpenedProject } from '@/shared/lib/vault-folder/project-vault-dir';

import en from '../../../../messages/en.json';

const opened = vi.hoisted(() => ({ path: '/people/dana/shop/atlas' }));

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (original) => ({
  ...(await original<object>()),
  getTauriVaultRootPath: () => opened.path,
}));
vi.mock('@/entities/vault-session', async (original) => ({
  ...(await original<object>()),
  useLocalVault: () => ({ status: 'loaded', handle: { name: 'shop' }, agentConfigStatus: null, lastLoadedAt: null }),
  useAgentServer: () => ({ pending: false, launch: { kind: 'app-bundled', command: '/app/mcp', args: [] }, reason: null }),
}));

import { useFolderMcp } from './use-folder-mcp';

function folderMcp() {
  const { result } = renderHook(() => useFolderMcp(), {
    wrapper: ({ children }) => (
      <IntlProvider locale="en" messages={en}>
        {children}
      </IntlProvider>
    ),
  });
  return result.current;
}

function environmentCopiedFor(client: AgentClientId): Record<string, string> {
  return JSON.parse(folderMcp().configTextOf(client)).mcpServers['ontology-atlas'].env;
}

beforeEach(() => {
  noteOpenedProject('/people/dana/shop/atlas', null);
  noteOpenedProject('/people/dana/atlas', null);
});

it.each(['cursor', 'antigravity'] as const)('names the project the app found around the map in the entry %s is given', (client) => {
  opened.path = '/people/dana/shop/atlas';
  noteOpenedProject(opened.path, '/people/dana/shop');
  expect(environmentCopiedFor(client)).toEqual({
    OATLAS_VAULT: '/people/dana/shop/atlas',
    OATLAS_REPO_ROOT: '/people/dana/shop',
  });
});

it.each(['claude-code', 'codex'] as const)('names the same project in the command %s is given', (client) => {
  opened.path = '/people/dana/shop/atlas';
  noteOpenedProject(opened.path, '/people/dana/shop');
  const text = folderMcp().configTextOf(client);
  expect(text).toContain("OATLAS_VAULT='/people/dana/shop/atlas'");
  expect(text).toContain("OATLAS_REPO_ROOT='/people/dana/shop'");
});

/** The folder above such a map is the home folder, which the app never confirms as a project. */
it.each(AGENT_CLIENTS)('names no code folder for $id when the app confirmed none, as for a map straight below the home folder', ({ id }) => {
  opened.path = '/people/dana/atlas';
  const folder = folderMcp();
  const text = folder.configTextOf(id);
  expect(text).toContain('OATLAS_VAULT');
  expect(text).not.toContain('OATLAS_REPO_ROOT');
  expect(text.replaceAll('/people/dana/atlas', '')).not.toContain('/people/dana');
  expect(folder.startFolder).toBe('atlas');
});
