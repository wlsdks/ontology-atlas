import { renderHook } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, expect, it, vi } from 'vitest';

import type { AgentClientId } from '@/entities/vault-session';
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

function environmentCopiedFor(client: AgentClientId): Record<string, string> {
  const { result } = renderHook(() => useFolderMcp(), {
    wrapper: ({ children }) => (
      <IntlProvider locale="en" messages={en}>
        {children}
      </IntlProvider>
    ),
  });
  return JSON.parse(result.current.configTextOf(client)).mcpServers['ontology-atlas'].env;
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

it('names no project the app has not confirmed, as for a map straight below the home folder', () => {
  opened.path = '/people/dana/atlas';
  expect(environmentCopiedFor('cursor')).toEqual({ OATLAS_VAULT: '/people/dana/atlas' });
});
