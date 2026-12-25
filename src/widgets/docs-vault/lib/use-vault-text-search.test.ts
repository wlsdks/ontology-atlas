import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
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
vi.mock('@/shared/lib/preferences/vault-index-preference', () => ({ vaultIndexPreference: { use: () => 'on' } }));
vi.mock('@/shared/lib/vault-folder/vault-index/tauri-vault-index', () => ({
  onVaultIndexUpdated: async (onUpdate: (update: VaultIndexUpdate) => void) => {
    bridge.updated.push(onUpdate);
    return () => undefined;
  },
  searchVaultIndex: bridge.search,
  vaultIndexStatus: bridge.status,
}));

import { useVaultTextSearch } from './use-vault-text-search';

const ready: VaultIndexStatus = { state: 'ready', indexed: 2, total: 2, sizeBytes: 1, allBytes: 1, vaults: 1 };

afterEach(() => {
  bridge.handle = { rootPath: '/vault' };
  bridge.search.mockReset();
  bridge.status.mockReset();
  bridge.updated = [];
});

describe('useVaultTextSearch', () => {
  it('gives the paths the index found and never a file text', async () => {
    bridge.status.mockResolvedValue(ready);
    bridge.search.mockResolvedValue({ hits: [{ path: 'wiki/b.md', rank: -2 }, { path: 'gone.md', rank: -1 }], status: ready });
    const { result } = renderHook(() => useVaultTextSearch({ query: ' 지도 ', enabled: true }));

    await waitFor(() => expect(result.current.hits).toEqual({ rootPath: '/vault', paths: ['wiki/b.md', 'gone.md'] }));
    expect(bridge.search).toHaveBeenCalledWith('/vault', '지도', 15);
    expect(result.current.status).toEqual(ready);
  });

  it('asks again when a pass indexes an edit', async () => {
    bridge.status.mockResolvedValue(ready);
    bridge.search.mockResolvedValue({ hits: [], status: ready });
    const { result } = renderHook(() => useVaultTextSearch({ query: 'fernbrake', enabled: true }));
    await waitFor(() => expect(result.current.hits?.paths).toEqual([]));

    bridge.search.mockResolvedValue({ hits: [{ path: 'wiki/a.md', rank: -1 }], status: ready });
    await waitFor(() => expect(bridge.updated.length).toBeGreaterThan(0));
    act(() => bridge.updated.forEach((onUpdate) => onUpdate({ rootPath: '/vault', status: ready, changed: true })));

    await waitFor(() => expect(result.current.hits?.paths).toEqual(['wiki/a.md']));
  });

  it('answers nothing while no folder is open', async () => {
    bridge.handle = null;
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => useVaultTextSearch({ query: '지도', enabled: true }));
      // Past every wait the search keeps (the query settling, the build poll), on a clock no load can slow.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000);
      });
      expect(result.current).toMatchObject({ hits: undefined, status: null, text: { kind: 'not-asked' } });
      expect(bridge.search).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
