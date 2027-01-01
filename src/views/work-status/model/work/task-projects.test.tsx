import { renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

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
