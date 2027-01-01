import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import { waitFor } from '@/tests/helpers/wait-for';
import { createTauriVaultHandle } from '@/shared/lib/vault-folder/native-vault/tauri-vault-handle';
import type { PickedProjects } from '@/shared/lib/projects-folder/tauri-projects-folder';

const mocks = vi.hoisted(() => ({
  projects: null as unknown,
  opens: [] as { rootPath: string; picked: string | null }[],
  panels: 0,
  listed: [] as unknown[],
  open: [] as string[],
  gone: [] as string[],
  put: [] as string[],
}));
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: async () => null }));
vi.mock('@/shared/lib/projects-folder/tauri-projects-folder', () => ({
  pickProjectsFolder: async () => mocks.projects,
  folderChoices: async () => ({ kind: 'ok', value: { choices: [{ folder: '/dev', open: mocks.open, moved: [] }] } }),
}));
vi.mock('@/shared/lib/open-vault/tauri-open-vault-tree-facts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  readPickedFolder: async () => ({ projectRoot: null, map: null, mapElsewhere: null, holdsConcepts: false, isCode: false, atlasTaken: false }),
}));
vi.mock('@/shared/lib/open-vault/tauri-open-vault', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  startOpenVault: async (rootPath: string, _onMessage: unknown, picked: string | null) => {
    mocks.opens.push({ rootPath, picked });
    throw new Error('read-failed');
  },
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => ({ tauriVaultPathExists: async (path: string) => mocks.gone.includes(path) ? Promise.reject('No such file or directory (os error 2)') : true }));
vi.mock('@/entities/local-fs-handle', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  putLocalFsHandle: async ({ desktopRootPath }: { desktopRootPath: string }) => void mocks.put.push(desktopRootPath),
  getLocalFsHandle: async () => mocks.listed[0] ?? null,
  listRecentLocalFsHandles: async () => mocks.listed,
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
  mocks.listed = [];
  mocks.open = [];
  mocks.gone = [];
  mocks.put = [];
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

it('opens no project that is not at its place, says so, and keeps the folder that is open', async () => {
  mocks.gone = ['/dev/shop'];
  const result = hook();
  const before = result.current.status;
  let answer: unknown;
  await act(async () => void (answer = await result.current.openAt('/dev/shop', { isOfChoice: true })));
  expect(answer).toMatchObject({ opened: false, refusal: 'path-missing' });
  expect(mocks.opens).toEqual([]);
  expect(result.current.status).toBe(before);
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

const listed = (rootPath: string) => ({ id: 'current', name: rootPath.split('/').at(-1), desktopRootPath: rootPath, handle: createTauriVaultHandle(rootPath), createdAt: 1, lastAccessedAt: 1 });

it.each([
  ['the project that was in front', [], '/dev/shop'],
  ['another of them where that one is gone', ['/dev/shop'], '/dev/blog'],
])('a launch opens the projects of one folder without asking which: %s', async (_, gone, front) => {
  mocks.listed = [listed('/dev/shop'), listed('/dev/blog')];
  mocks.open = ['/dev/shop', '/dev/blog'];
  mocks.gone = gone;
  const result = hook();
  await waitFor(() => expect(mocks.opens.map(({ rootPath }) => rootPath)).toEqual([front]));
  expect(result.current.awaitingVaultChoice).toBe(false);
  await waitFor(() => expect(result.current.recentVaults).toHaveLength(1));
  // What is read of the replacement is written with its own record.
  expect(mocks.put).toEqual(gone.length > 0 ? [front] : []);
});
