import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';
import type { ProjectSourceBindings } from '@/shared/lib/project-source/project-source-protocol';
import { noteOpenedProject } from '@/shared/lib/vault-folder/project-vault-dir';

const vault = vi.hoisted(() => ({ handle: {}, sources: null as unknown as ProjectSourceBindings }));
vi.mock('@/entities/vault-session', () => ({ useLocalVaultState: () => ({ handle: vault.handle }) }));
vi.mock('@/shared/lib/project-source/project-source-store', () => ({
  createVaultFileProjectSourceStore: () => ({ read: async () => vault.sources }),
}));

import { useConnectedCode } from './use-connected-code';

const bound = (rootPath: string, kind: 'git' | 'folder' = 'git'): ProjectSourceBindings => ({
  status: 'ok', gone: [], bindings: [{ projectSlug: 'projects/shop', sourceId: 's1', rootPath, kind, boundAt: '2026-12-01T00:00:00Z' }],
});
const NOTHING: ProjectSourceBindings = { status: 'missing', bindings: [], gone: [] };

async function codeOf(vaultPath: string) {
  const view = renderHook(() => useConnectedCode(vaultPath));
  await act(async () => {});
  return view.result;
}

beforeEach(() => {
  vault.handle = {};
  vault.sources = NOTHING;
});

it.each<[string, string, ProjectSourceBindings, string]>([
  ['a map inside the connected repository', '/code/shop/docs/ontology', bound('/code/shop'), 'connected'],
  ['a map that is the connected repository', '/code/shop', bound('/code/shop/'), 'connected'],
  ['code connected from another folder', '/notes/shop', bound('/code/shop'), 'out-of-reach'],
  ['a repository whose name only starts the map\'s path', '/code/shop-notes', bound('/code/shop'), 'out-of-reach'],
  ['a connected folder without Git, which the server does not find by itself', '/code/shop/docs/ontology', bound('/code/shop', 'folder'), 'out-of-reach'],
  ['a record of connections that cannot be read', '/notes/shop', { status: 'malformed', bindings: [], gone: [] }, 'out-of-reach'],
  ['nothing connected', '/notes/shop', NOTHING, 'none'],
])('%s', async (_what, vaultPath, sources, code) => {
  vault.sources = sources;
  expect((await codeOf(vaultPath)).current).toBe(code);
});

it('reads the project the map stands in with nothing connected', async () => {
  noteOpenedProject('/code/cart/atlas', '/code/cart');
  expect((await codeOf('/code/cart/atlas')).current).toBe('connected');
});

it('sees code connected while the panel is there', async () => {
  const code = await codeOf('/code/shop/docs/ontology');
  expect(code.current).toBe('none');
  vault.sources = bound('/code/shop');
  await act(async () => { lookAtGitAgain(); });
  expect(code.current).toBe('connected');
});
