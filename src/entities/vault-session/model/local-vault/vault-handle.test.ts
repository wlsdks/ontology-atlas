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

import type { OpenedFolder } from '@/shared/lib/open-vault/tree-facts-protocol';
import { createTauriVaultHandle } from '@/shared/lib/vault-folder/native-vault/tauri-vault-handle';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { openedProjectOf } from '@/shared/lib/vault-folder/project-vault-dir';
import { firstMapGoesBeside, isCodeWithoutMap } from '@/shared/lib/vault-folder/project-vault-dir';
import { resolveVaultHandle, savedNameOf } from './vault-handle';

afterEach(() => resetTauriApiMock(tauriApiMock));

const picked = (rootPath: string, found: Partial<OpenedFolder>, asksForMap: 'never' | 'always' = 'always') => {
  installInvoke(tauriApiMock, ({ command, args }) => {
    if (command !== 'read_picked_folder') return null;
    // Asked of the folder the person granted, never of one inside it.
    if ((args as { rootPath: string }).rootPath !== rootPath) throw new Error('vault-root-not-granted');
    return { map: null, mapElsewhere: null, holdsConcepts: false, isCode: false, atlasTaken: false, projectRoot: null, ...found };
  });
  return resolveVaultHandle(createTauriVaultHandle(rootPath), { asksForMap });
};

it('opens the map Rust found in the picked project, under the name of the project', async () => {
  const resolved = await picked('/work/todo-shop/', { map: 'docs/ontology', isCode: true });
  expect(getTauriVaultRootPath(resolved.handle)).toBe('/work/todo-shop/docs/ontology');
  expect(resolved).toMatchObject({ redirectedFrom: '/work/todo-shop/', codeProjectRoot: null });
  expect(savedNameOf(resolved, 'todo-shop')).toBe('todo-shop');
});

it.each([
  [{}, 'beside'],
  [{ atlasTaken: true }, 'inside'],
  [{ atlasTaken: true, mapElsewhere: 'docs-map' }, 'beside'],
  [{ map: '' }, 'made'],
] as const)('notes where the first map of code opened as it is goes: %o', async (found, firstMap) => {
  await picked('/work/plain', { isCode: true, ...found }, 'never');
  expect({ without: isCodeWithoutMap('/work/plain'), beside: firstMapGoesBeside('/work/plain') })
    .toEqual({ without: firstMap !== 'made', beside: firstMap === 'beside' });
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

it('knows the project around a map only by the app\'s answer for the map that opened', async () => {
  await picked('/work/todo-shop', { map: 'atlas', projectRoot: '/work/todo-shop' });
  expect(openedProjectOf('/work/todo-shop/atlas')).toBe('/work/todo-shop');
  expect(openedProjectOf('/work/todo-shop')).toBeNull();

  await picked('/work/todo-shop/atlas', { map: '', projectRoot: null });
  expect(openedProjectOf('/work/todo-shop/atlas')).toBeNull();

  await picked('/work/nested/atlas', { map: 'atlas', projectRoot: '/work/nested/atlas' });
  await resolveVaultHandle(createTauriVaultHandle('/work/nested/atlas'), { followHeldMap: false });
  expect(openedProjectOf('/work/nested/atlas')).toBeNull();
});

it('knows the project of a map Create has just made, before its first note', async () => {
  await picked('/work/new-shop/atlas', { map: null, projectRoot: '/work/new-shop' });
  expect(openedProjectOf('/work/new-shop/atlas')).toBe('/work/new-shop');
});

it('forgets the project of a folder that can no longer be read', async () => {
  await picked('/work/gone/atlas', { map: '', projectRoot: '/work/gone' });
  installInvoke(tauriApiMock, () => {
    throw new Error('vault-root-not-granted');
  });
  await resolveVaultHandle(createTauriVaultHandle('/work/gone/atlas'));
  expect(openedProjectOf('/work/gone/atlas')).toBeNull();
});
