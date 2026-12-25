import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import type { PickedProjects } from '@/shared/lib/projects-folder/tauri-projects-folder';

const mocks = vi.hoisted(() => ({
  projects: null as unknown,
  opens: [] as { rootPath: string; picked: string | null }[],
  panels: 0,
}));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: async () => null }));
vi.mock('@/shared/config/several-projects', () => ({ SEVERAL_PROJECTS: true }));
vi.mock('@/shared/lib/projects-folder/tauri-projects-folder', () => ({ pickProjectsFolder: async () => mocks.projects }));
vi.mock('@/shared/lib/open-vault/tauri-open-vault-tree-facts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  readPickedFolder: async () => ({ projectRoot: null, map: null, mapElsewhere: null, isCode: false, atlasTaken: false }),
}));
vi.mock('@/shared/lib/open-vault/tauri-open-vault', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  startOpenVault: async (rootPath: string, _onMessage: unknown, picked: string | null) => {
    mocks.opens.push({ rootPath, picked });
    throw new Error('read-failed');
  },
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => ({ tauriVaultPathExists: async () => true }));
vi.mock('@/entities/local-fs-handle', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  putLocalFsHandle: async () => {},
  getLocalFsHandle: async () => null,
  listRecentLocalFsHandles: async () => [],
  touchLocalFsHandle: async () => {},
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-location', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pickTauriVaultDirectory: async () => {
    mocks.panels += 1;
    return null;
  },
}));

import { useLocalVaultInternal } from './use-local-vault';

beforeEach(() => {
  mocks.projects = null;
  mocks.opens = [];
  mocks.panels = 0;
});
const hook = () => renderHook(() => useLocalVaultInternal()).result;

it('a pick opens nothing: it hands the folder to the window, and a cancelled one keeps what stands there', async () => {
  const result = hook();
  const picked: PickedProjects = { folder: '/dev', isOpen: false };
  mocks.projects = picked;
  await act(async () => void (await result.current.open()));
  expect(result.current.pickedProjects).toMatchObject(picked);
  const before = result.current.pickedProjects;
  mocks.projects = null;
  await act(async () => void (await result.current.open()));
  expect(result.current.pickedProjects).toBe(before);
  expect(mocks.opens).toEqual([]);
  expect(result.current.status).not.toBe('opening');
});

it('a door that makes something new picks its one folder as it always did', async () => {
  const result = hook();
  await act(async () => void (await result.current.open({ starter: { locale: 'en' } as never })));
  expect(mocks.panels).toBe(1);
  expect(result.current.pickedProjects).toBeNull();
});

it('records a folder opened as one as picked, and not a project whose permission its choice keeps', async () => {
  const result = hook();
  await act(async () => void (await result.current.openAt('/dev/notes', { isOfChoice: false })));
  await act(async () => void (await result.current.openAt('/dev/shop', { isOfChoice: true })));
  expect(mocks.opens).toEqual([{ rootPath: '/dev/notes', picked: '/dev/notes' }, { rootPath: '/dev/shop', picked: null }]);
});

it('asks again about a folder without the panel, as another pick', async () => {
  const result = hook();
  act(() => result.current.chooseProjects('/dev'));
  expect(result.current.pickedProjects).toMatchObject({ folder: '/dev', isOpen: false });
  const before = result.current.pickedProjects;
  act(() => result.current.chooseProjects('/dev'));
  expect(result.current.pickedProjects?.pick).not.toBe(before?.pick);
  expect(mocks.panels).toBe(0);
  expect(mocks.opens).toEqual([]);
});
