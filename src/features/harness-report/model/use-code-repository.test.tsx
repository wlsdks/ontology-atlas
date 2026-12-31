import { renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { expect, it, vi } from 'vitest';

const record = vi.hoisted(() => ({ bindings: [] as Array<{ rootPath: string; isOfOpenRepository: boolean }> }));
const folder = vi.hoisted(() => ({ reads: 0, docs: [] as unknown[] }));
folder.docs = [{ slug: 'shop', get frontmatter() { folder.reads += 1; return { kind: 'project' }; } }];
const vault = vi.hoisted(() => ({ handle: { root: '/shop/map' }, status: 'loaded' }));

vi.mock('@/entities/vault-session', () => ({
  useDataSourceMode: () => 'local',
  useLocalVaultState: () => vault,
  useOpenFolderManifest: () => ({ docs: folder.docs }),
}));
vi.mock('@/shared/lib/project-source/project-source-store', () => ({
  createVaultFileProjectSourceStore: () => ({
    list: async () => ({ status: 'ok', bindings: record.bindings, gone: [] }),
    read: async () => ({ status: 'ok', bindings: record.bindings, gone: [] }),
  }),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({
  getTauriVaultRootPath: (handle: { root?: string } | null) => handle?.root ?? null,
}));

import { useCodeRepository } from './use-code-repository';

it('looks through no document while it is not asked', async () => {
  folder.reads = 0;
  const { result, rerender } = renderHook(({ isAsked }) => useCodeRepository(isAsked), { initialProps: { isAsked: false } });
  expect(result.current.root).toBeNull();
  expect(folder.reads).toBe(0);
  rerender({ isAsked: true });
  await waitFor(() => expect(result.current.root).toBe('/shop/map'));
});

it.each([
  ['the open folder itself, with none connected', [], '/shop/map', true],
  ['a connected folder of the same repository', [{ rootPath: '/shop', isOfOpenRepository: true }], '/shop', true],
  ['a connected folder of another repository', [{ rootPath: '/till', isOfOpenRepository: false }], '/till', false],
])('says whether Git shows %s', async (_, bindings, root, isShownInGit) => {
  record.bindings = bindings;
  const { result } = renderHook(() => useCodeRepository());
  await waitFor(() => expect(result.current.root).toBe(root));
  expect(result.current.isShownInGit).toBe(isShownInGit);
});
