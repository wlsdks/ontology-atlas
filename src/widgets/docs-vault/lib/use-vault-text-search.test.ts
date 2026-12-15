import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import type { VaultDoc } from '@/entities/docs-vault';
import type { VaultIndexStatus, VaultIndexUpdate } from '@/shared/lib/vault-folder/vault-index/tauri-vault-index';

const bridge = vi.hoisted(() => ({
  handle: { rootPath: '/vault' } as { rootPath: string } | null,
  search: vi.fn(),
  status: vi.fn(),
  updated: [] as Array<(update: VaultIndexUpdate) => void>,
}));

vi.mock('@/entities/vault-session', () => {
  const readVault = () => ({ handle: bridge.handle });
  return {
    useLocalVault: readVault,
    useLocalVaultState: readVault,
    useLocalVaultActions: readVault,
  };
});
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({
  getTauriVaultRootPath: (handle: { rootPath: string }) => handle.rootPath,
}));
vi.mock('@/shared/lib/vault-folder/vault-index/tauri-vault-index', () => ({
  onVaultIndexUpdated: async (onUpdate: (update: VaultIndexUpdate) => void) => {
    bridge.updated.push(onUpdate);
    return () => undefined;
  },
  searchVaultIndex: bridge.search,
  vaultIndexStatus: bridge.status,
  vaultIndexPreference: { use: () => 'on' },
}));

import { hitEntry, useVaultTextSearch } from './use-vault-text-search';

function doc(slug: string): VaultDoc {
  return {
    slug,
    path: `${slug}.md`,
    title: slug,
    tags: [],
    frontmatter: {},
    updatedAt: '2026-01-01T00:00:00.000Z',
    linksOut: [],
    mtime: 1,
  };
}

const ready: VaultIndexStatus = { state: 'ready', indexed: 2, total: 2, sizeBytes: 1, allBytes: 1, vaults: 1 };

afterEach(() => {
  bridge.handle = { rootPath: '/vault' };
  bridge.search.mockReset();
  bridge.status.mockReset();
  bridge.updated = [];
});

describe('useVaultTextSearch', () => {
  it('gives the hit documents their text and leaves the rest to titles', async () => {
    bridge.status.mockResolvedValue(ready);
    bridge.search.mockResolvedValue({ hits: [{ path: 'wiki/b.md', rank: -2 }, { path: 'gone.md', rank: -1 }], status: ready });
    const getDocContent = vi.fn(async () => '---\ntitle: B\n---\n지도를 읽는다');
    const docs = [doc('wiki/a'), doc('wiki/b')];
    const { result } = renderHook(() => useVaultTextSearch({ query: ' 지도 ', docs, getDocContent }));

    await waitFor(() => expect(result.current.bodyIndex?.size).toBe(1));
    expect(bridge.search).toHaveBeenCalledWith('/vault', '지도', 15);
    expect(getDocContent).toHaveBeenCalledWith('wiki/b');
    expect(result.current.bodyIndex?.get('wiki/b')?.raw).toBe('지도를 읽는다');
    expect(result.current.status).toEqual(ready);
  });

  it('asks again when a pass indexes an edit, without the document list changing', async () => {
    bridge.status.mockResolvedValue(ready);
    bridge.search.mockResolvedValue({ hits: [], status: ready });
    const getDocContent = vi.fn(async () => 'fernbrake');
    const docs = [doc('wiki/a')];
    const { result } = renderHook(() => useVaultTextSearch({ query: 'fernbrake', docs, getDocContent }));
    await waitFor(() => expect(result.current.bodyIndex?.size).toBe(0));

    bridge.search.mockResolvedValue({ hits: [{ path: 'wiki/a.md', rank: -1 }], status: ready });
    await waitFor(() => expect(bridge.updated.length).toBeGreaterThan(0));
    act(() => bridge.updated.forEach((onUpdate) => onUpdate({ rootPath: '/vault', status: ready, changed: true })));

    await waitFor(() => expect(result.current.bodyIndex?.get('wiki/a')?.raw).toBe('fernbrake'));
  });

  it('answers nothing while no folder is open', async () => {
    bridge.handle = null;
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => useVaultTextSearch({ query: '지도', docs: [doc('a')], getDocContent: vi.fn() }));
      // Past every wait the search keeps (the query settling, the build poll), on a clock no load can slow.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
      });
      expect(result.current).toEqual({ bodyIndex: undefined, status: null });
      expect(bridge.search).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('hitEntry', () => {
  it('shows a frontmatter line when the term is only there', () => {
    const text = '---\ndomain: [domains/search]\n---\nBody without it.';
    expect(hitEntry(text, 'k', 'domains/search').raw).toBe(text);
    expect(hitEntry(text, 'k', 'body').raw).toBe('Body without it.');
  });
});
