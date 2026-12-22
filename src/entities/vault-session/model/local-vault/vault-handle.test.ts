/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';

import { installInvoke, resetTauriApiMock } from '../../../../../tests/helpers/tauri-invoke-calls';

const tauriApiMock = vi.hoisted(() => ({
  runtimeAvailable: false,
  invoke: vi.fn(),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: tauriApiMock.invoke,
  isTauri: () => tauriApiMock.runtimeAvailable,
}));

import type { PickedFolder } from '@/shared/lib/open-vault/tree-facts-protocol';
import { createTauriVaultHandle } from '@/shared/lib/vault-folder/native-vault/tauri-vault-handle';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { resolveVaultHandle, savedNameOf } from './vault-handle';

afterEach(() => resetTauriApiMock(tauriApiMock));

const picked = (rootPath: string, found: Partial<PickedFolder>) => {
  installInvoke(tauriApiMock, ({ command, args }) => {
    if (command !== 'read_picked_folder') return null;
    // Asked of the folder the person granted, never of one inside it.
    if ((args as { rootPath: string }).rootPath !== rootPath) throw new Error('vault-root-not-granted');
    return { map: null, isCode: false, atlasTaken: false, ...found };
  });
  return resolveVaultHandle(createTauriVaultHandle(rootPath), { detectCodeProject: true });
};

it('opens the map Rust found in the picked project, under the name of the project', async () => {
  const resolved = await picked('/work/todo-shop/', { map: 'docs/ontology', isCode: true });
  expect(getTauriVaultRootPath(resolved.handle)).toBe('/work/todo-shop/docs/ontology');
  expect(resolved).toMatchObject({ redirectedFrom: '/work/todo-shop/', codeProjectRoot: null });
  expect(savedNameOf(resolved, 'todo-shop')).toBe('todo-shop');
});

it('writes a wiki or an organization in the folder picked, whatever map stands inside it', async () => {
  await picked('/work/acme', { map: 'atlas' });
  const handle = createTauriVaultHandle('/work/acme');
  expect(await resolveVaultHandle(handle, { followHeldMap: false })).toMatchObject({ handle, redirectedFrom: null });
});

it('names a map picked by itself after its project, and keeps a name the person gave', async () => {
  const resolved = await picked('/work/todo-shop/docs/ontology', { map: '' });
  expect(savedNameOf(resolved, 'ontology')).toBe('todo-shop');
  expect(savedNameOf(resolved, 'My shop')).toBe('My shop');
});

it('opens a folder that cannot be read as it was picked', async () => {
  installInvoke(tauriApiMock, () => {
    throw new Error('vault-root-not-granted');
  });
  const handle = createTauriVaultHandle('/work/locked');
  expect(await resolveVaultHandle(handle)).toMatchObject({ handle, redirectedFrom: null, codeProjectRoot: null });
});
