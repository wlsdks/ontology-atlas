import { renderHook } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, expect, it, vi } from 'vitest';

import { AGENT_CLIENTS, type AgentClientId } from '@/entities/vault-session';
import { noteOpenedProject } from '@/shared/lib/vault-folder/project-vault-dir';

import en from '../../../../messages/en.json';

const opened = vi.hoisted(() => ({ path: '/people/dana/shop/atlas', config: null as object | null }));

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (original) => ({
  ...(await original<object>()),
  getTauriVaultRootPath: () => opened.path,
}));
vi.mock('@/entities/vault-session', async (original) => ({
  ...(await original<object>()),
  useLocalVault: () => ({ status: 'loaded', handle: { name: 'shop' }, agentConfigStatus: opened.config, lastLoadedAt: null }),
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
  opened.config = null;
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

/** The folder above this map is the home folder, which the app never confirms as a project. */
it.each(AGENT_CLIENTS)('names a code folder for $id only once the app has confirmed one, never the folder above the map', ({ id }) => {
  opened.path = '/people/dana/atlas';
  const unconfirmed = folderMcp();
  const text = unconfirmed.configTextOf(id);
  expect(text).toContain('/people/dana/atlas');
  expect(text).not.toContain('OATLAS_REPO_ROOT');
  expect(text.replaceAll('/people/dana/atlas', '')).not.toContain('/people/dana');
  expect(unconfirmed.startFolder).toBeNull();

  opened.path = '/people/dana/shop/atlas';
  noteOpenedProject(opened.path, '/people/dana/shop');
  const confirmed = folderMcp();
  expect(confirmed.configTextOf(id)).toContain('OATLAS_REPO_ROOT');
  expect(confirmed.startFolder).toBe('shop');
});

it('hands over a command that says which folder to fill in when Atlas does not know the project', () => {
  opened.path = '/people/dana/shop/atlas';
  const folder = folderMcp();
  expect(folder.configTextOf('claude-code')).toMatch(/^cd '<absolute path to the folder you start Claude Code in>' && /);
  // Codex keeps one connection for every folder, so nothing is left to fill in.
  expect(folder.configTextOf('codex')).toMatch(/^codex mcp add ontology-atlas --env OATLAS_VAULT='\/people\/dana\/shop\/atlas' -- /);
});

it('tells a readable Codex config that starts another server from one it cannot read', () => {
  const codex = AGENT_CLIENTS.find(({ id }) => id === 'codex')!;
  const fileWith = (codexRegisteredCommand: string | null) => {
    opened.config = { codexConfig: true, codexConfigValid: false, codexConfigLacksEntry: false, codexRegisteredCommand };
    return folderMcp().mcpFactsOf(codex).file;
  };
  expect(fileWith('node')).toBe('different');
  expect(fileWith(null)).toBe('invalid');
});
