import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { noteOpenedProject } from '@/shared/lib/vault-folder/project-vault-dir';

import { addedProjects } from './added-projects';
import { useTaskProjects } from './task-projects';

const MAP_APART = '/maps/shop';
vi.mock('@/entities/vault-session', () => ({ useLocalVaultState: () => ({ handle: {} }), folderStandsAt: async () => null }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (original) => ({ ...(await original<object>()), getTauriVaultRootPath: () => MAP_APART }));

const opened = vi.hoisted(() => ({ now: null as unknown }));
vi.mock('@/features/projects-folder', async (original) => ({ ...(await original<object>()), useOpenChoice: () => opened.now }));
const aloneAt = (path: string) => ({ path, name: path.split('/').at(-1)!, above: 'work', isGone: false });

afterEach(() => void (opened.now = null));
afterEach(() => addedProjects.remove('/work/blog'));

it('means a new task for the open folder while the work of another is on show, also where its map lies elsewhere', () => {
  addedProjects.add('/work/blog');
  const { result } = renderHook(() => useTaskProjects('/work/blog', '/code/shop'));
  expect(result.current?.open.map(({ path }) => path)).toEqual(['/code/shop', '/work/blog']);
  expect(result.current?.meant).toBe('/code/shop');
});

it('calls the open folder by its project, not by its map, whichever work is on show', () => {
  addedProjects.add('/work/blog');
  for (const repository of ['/code/shop', '/work/blog']) {
    const { result } = renderHook(() => useTaskProjects(repository, '/code/shop/docs/ontology'));
    expect(result.current?.open.map(({ name }) => name)).toEqual(['shop', 'blog']);
    expect(result.current?.meant).toBe('/code/shop');
  }
});

it('calls a project without Git by its folder, where the map is all that Work could look at', () => {
  addedProjects.add('/work/blog');
  noteOpenedProject('/people/calm/atlas', '/people/calm');
  const { result } = renderHook(() => useTaskProjects('/people/calm/atlas', '/people/calm/atlas'));
  expect(result.current?.open).toEqual([{ path: '/people/calm', name: 'calm' }, { path: '/work/blog', name: 'blog' }]);
  expect(result.current?.meant).toBe('/people/calm');
  // A repository that is called `atlas` itself.
  const own = renderHook(() => useTaskProjects('/people/dana/atlas', '/people/dana/atlas'));
  expect(own.result.current?.meant).toBe('/people/dana/atlas');
});

it('lists the open folder beside the projects that were opened together, and means it', () => {
  opened.now = { projects: [aloneAt('/work/bank'), aloneAt('/work/blog')], isLooking: false };
  for (const repository of ['/code/shop', '/work/blog']) {
    const { result } = renderHook(() => useTaskProjects(repository, '/code/shop/docs/ontology'));
    expect(result.current?.open.map(({ name }) => name)).toEqual(['bank', 'blog', 'shop']);
    expect(result.current?.meant).toBe('/code/shop');
  }
});

it('lists a project once that is open together with others', () => {
  opened.now = { projects: [aloneAt('/code/shop'), aloneAt('/work/blog')], isLooking: false };
  const { result } = renderHook(() => useTaskProjects('/code/shop', '/code/shop/docs/ontology'));
  expect(result.current?.open.map(({ path }) => path)).toEqual(['/code/shop', '/work/blog']);
});
