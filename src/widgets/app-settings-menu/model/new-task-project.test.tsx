import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { newTaskProjects, useFollowNewTaskProjects } from './new-task-project';

const folder = vi.hoisted(() => ({ root: null as string | null, open: '/work/shop/docs/ontology', together: null as unknown }));
vi.mock('@/entities/vault-session', () => ({ useLocalVaultState: () => ({ handle: {} }) }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({ getTauriVaultRootPath: () => folder.open }));
vi.mock('@/features/harness-report', () => ({ useBoundCodeFolder: () => ({ root: folder.root, goneProject: null, settled: true }) }));
vi.mock('@/features/projects-folder', async (original) => ({ ...(await original<object>()), useOpenChoice: () => folder.together }));
vi.mock('@/shared/lib/started-work/new-task-choices', () => ({ projectOnWork: () => null, useNewTaskChoices: () => undefined }));
afterEach(() => {
  folder.root = null;
  folder.open = '/work/shop/docs/ontology';
  folder.together = null;
});

it.each([
  [null, '/work/shop/docs/ontology', 'shop'],
  [null, '/work/notes', 'notes'],
  ['/work/code', '/work/notes', 'code'],
  ['/work/atlas', '/work/atlas/docs/ontology', 'atlas'],
])('names the project of code %s and folder %s as every other screen does', (root, open, name) => {
  Object.assign(folder, { root, open });
  renderHook(() => useFollowNewTaskProjects());
  expect(newTaskProjects().shown?.name).toBe(name);
});

const project = (path: string) => ({ path, name: path.split('/').at(-1)!, above: 'work', isGone: false });

it.each([
  ['/code/shop', '/code/shop/docs/ontology', ['bank', 'blog', 'shop'], 'shop'],
  ['/work/blog', '/work/blog/docs/ontology', ['bank', 'blog'], 'blog'],
])('shows the project of %s, opened after two that were opened together', (root, open, names, shown) => {
  Object.assign(folder, { root, open, together: { projects: [project('/work/bank'), project('/work/blog')], isLooking: false } });
  renderHook(() => useFollowNewTaskProjects());
  expect(newTaskProjects().open?.map(({ name }) => name)).toEqual(names);
  expect(newTaskProjects().shown?.name).toBe(shown);
});
