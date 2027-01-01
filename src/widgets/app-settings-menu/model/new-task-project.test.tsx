import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { newTaskProjects, useFollowNewTaskProjects } from './new-task-project';

const folder = vi.hoisted(() => ({ root: null as string | null, open: '/work/shop/docs/ontology' }));
vi.mock('@/entities/vault-session', () => ({ useLocalVaultState: () => ({ handle: {} }) }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({ getTauriVaultRootPath: () => folder.open }));
vi.mock('@/features/harness-report', () => ({ useBoundCodeFolder: () => ({ root: folder.root, goneProject: null, settled: true }) }));
vi.mock('@/features/projects-folder', () => ({ useOpenChoice: () => null, namesApart: () => new Map(), projectAround: () => null }));
vi.mock('@/shared/lib/started-work/new-task-choices', () => ({ projectOnWork: () => null, useNewTaskChoices: () => undefined }));
afterEach(() => {
  folder.root = null;
  folder.open = '/work/shop/docs/ontology';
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
