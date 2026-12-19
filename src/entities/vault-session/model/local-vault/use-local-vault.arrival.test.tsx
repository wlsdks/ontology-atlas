import { act, renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';

const tauri = vi.hoisted(() => ({
  tauriVaultPathExists: vi.fn(async () => true),
  listTauriDirectoryNames: vi.fn(async () => [] as string[]),
  createTauriVaultHandle: vi.fn((rootPath: string) => ({ kind: 'directory' as const, name: 'vault', rootPath })),
  getTauriVaultRootPath: vi.fn((h: { rootPath?: string }) => h?.rootPath),
  pickTauriVaultDirectory: vi.fn(),
}));

const store = vi.hoisted(() => ({
  getLocalFsHandle: vi.fn<() => Promise<LocalFsHandleRecord | undefined>>(async () => undefined),
  listRecentLocalFsHandles: vi.fn(async () => [] as LocalFsHandleRecord[]),
  putLocalFsHandle: vi.fn(async () => {}),
  touchLocalFsHandle: vi.fn(async () => {}),
  forgetRecentLocalFsHandle: vi.fn(async () => {}),
  deleteLocalFsHandle: vi.fn(async () => {}),
  verifyHandlePermission: vi.fn<() => Promise<PermissionState>>(async () => 'granted'),
}));

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-handle', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-location', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({ ...(await importOriginal<object>()), ...tauri }));
vi.mock('@/entities/local-fs-handle', () => ({ CURRENT_LOCAL_FS_HANDLE_ID: 'current', ...store }));
vi.mock('@/entities/vault-session/model/held-folder/held-open', async (importOriginal) =>
  (await import('@/tests/helpers/fake-held-open')).fakedHeldOpenModule(importOriginal));

import { heldOpens, type FakeHeldOpen } from '@/tests/helpers/fake-held-open';
import { useLocalVaultInternal } from './use-local-vault';

function build(slugs: string[]) {
  return {
    manifest: {
      version: '1',
      generatedAt: '',
      docs: slugs.map((slug) => ({ slug, path: `${slug}.md`, title: slug, frontmatter: {} })),
      backlinkSources: {},
      tags: {},
      tree: { name: 'vault', path: '', type: 'dir' as const },
    } as never,
    fileHandles: new Map<string, FileSystemFileHandle>(),
  };
}

type Read = (root: FileSystemDirectoryHandle, rootPath: string, open: FakeHeldOpen) => Promise<ReturnType<typeof build>>;

function folder(name: string): LocalFsHandleRecord {
  const rootPath = `/Users/dana/${name}`;
  return {
    id: 'current',
    handle: { kind: 'directory', name, rootPath } as unknown as FileSystemDirectoryHandle,
    desktopRootPath: rootPath,
    name,
    createdAt: 1,
    lastAccessedAt: 1,
  };
}

const record = folder('vault');

beforeEach(() => {
  store.getLocalFsHandle.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.clearAllMocks();
  heldOpens.reset();
});

describe('opening a folder whose documents arrive over time', () => {
  it('shows the read part beside an honest count, then exactly the finished folder', async () => {
    const partial = build(['atlas', 'domains/order']);
    const full = build(['atlas', 'domains/order', 'capabilities/checkout']);
    let finish: () => void = () => undefined;
    heldOpens.read.mockImplementation((async (_root, _path, open) => {
      open.progress({ read: 2, total: 3 });
      open.arrive(partial);
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      return full;
    }) as Read);
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));

    let opened: Promise<unknown> = Promise.resolve();
    act(() => {
      opened = hook.result.current.openRecent(record);
    });
    await waitFor(() => expect(hook.result.current.arrivalStore.get()).toBe(partial.manifest));
    expect(hook.result.current.partialTotal).toBe(3);
    expect(hook.result.current.status).toBe('loading');
    expect(hook.result.current.manifest).toBeNull();
    expect(hook.result.current.isReloadingSameVault).toBe(false);
    expect(hook.result.current.loadProgressStore.get()).toEqual({ read: 2, total: 3 });

    await act(async () => {
      finish();
      await opened;
    });
    expect(hook.result.current.status).toBe('loaded');
    expect(hook.result.current.manifest).toBe(full.manifest);
    expect(hook.result.current.partialTotal).toBe(0);
    expect(hook.result.current.loadProgressStore.get()).toBeNull();
  });

  it('lets the read part go once the folder settles, even from a screen that kept the arriving value', async () => {
    const partial = build(['atlas', 'domains/order']);
    let finish: () => void = () => undefined;
    heldOpens.read.mockImplementation((async (_root, _path, open) => {
      open.progress({ read: 2, total: 3 });
      open.arrive(partial);
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      return build(['atlas', 'domains/order', 'capabilities/checkout']);
    }) as Read);
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
    let opened: Promise<unknown> = Promise.resolve();
    act(() => {
      opened = hook.result.current.openRecent(record);
    });
    await waitFor(() => expect(hook.result.current.partialTotal).toBe(3));
    const keptWhileArriving = hook.result.current;

    await act(async () => {
      finish();
      await opened;
    });
    expect(Object.values(keptWhileArriving)).not.toContain(partial.manifest);
    expect(keptWhileArriving.arrivalStore.get()).toBeNull();
  });

  it('re-reads an open folder without opening it again or publishing a part of it', async () => {
    heldOpens.read.mockResolvedValue(build(['atlas']));
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
    await act(async () => {
      await hook.result.current.openRecent(record);
    });
    const manifest = hook.result.current.manifest;

    await act(async () => {
      await hook.result.current.refresh();
    });
    expect(heldOpens.opens).toHaveLength(1);
    expect(hook.result.current.arrivalStore.get()).toBeNull();
    expect(hook.result.current.manifest).toBe(manifest);
  });

  it('drops the previous folder the moment the next one starts arriving, so nothing writes into it', async () => {
    const written = vi.fn();
    const orderHandle = {
      kind: 'file',
      name: 'order.md',
      getFile: async () => ({ lastModified: 1, text: async () => '# order' }),
      createWritable: async () => ({ write: written, close: async () => undefined }),
    } as unknown as FileSystemFileHandle;
    const first = build(['domains/order']);
    first.fileHandles.set('domains/order', orderHandle);
    heldOpens.read.mockResolvedValueOnce(first);
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
    await act(async () => {
      await hook.result.current.openRecent(folder('a'));
    });
    expect(hook.result.current.fileHandles.size).toBe(1);

    const partial = build(['domains/order']);
    heldOpens.read.mockImplementationOnce(((_root, _path, open) => {
      open.progress({ read: 1, total: 900 });
      open.arrive(partial);
      return new Promise(() => undefined);
    }) as Read);
    act(() => {
      void hook.result.current.openRecent(folder('b'));
    });
    // The store takes the partial manifest before React renders its count, so the wait reads both.
    await waitFor(() => {
      expect(hook.result.current.arrivalStore.get()).toBe(partial.manifest);
      expect(hook.result.current.partialTotal).toBe(900);
    });
    expect(hook.result.current.manifest).toBeNull();
    expect(hook.result.current.fileHandles.size).toBe(0);
    expect(hook.result.current.imageHandles.size).toBe(0);
    expect(hook.result.current.sourceHandles.size).toBe(0);
    await expect(hook.result.current.saveDoc('domains/order', '# changed', { expectedText: '# order' })).rejects.toThrow('still being read');
    expect(written).not.toHaveBeenCalled();
  });

  it('never shows a count from a read that has settled or a folder that was left', async () => {
    let lateProgress: ((progress: { read: number; total: number }) => void) | undefined;
    heldOpens.read.mockImplementationOnce((async (_root, _path, open) => {
      lateProgress = (progress) => open.progress(progress);
      open.progress({ read: 3, total: 900 });
      throw new Error('unreadable');
    }) as Read);
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
    await act(async () => {
      await hook.result.current.openRecent(record);
    });
    expect(hook.result.current.status).toBe('error');
    lateProgress?.({ read: 4, total: 900 });
    expect(hook.result.current.loadProgressStore.get()).toBeNull();

    heldOpens.read.mockImplementationOnce(((_root, _path, open) => {
      open.progress({ read: 5, total: 900 });
      return new Promise(() => undefined);
    }) as Read);
    act(() => {
      void hook.result.current.openRecent(record);
    });
    await waitFor(() => expect(hook.result.current.loadProgressStore.get()).toEqual({ read: 5, total: 900 }));
    await act(async () => {
      await hook.result.current.close();
    });
    expect(hook.result.current.loadProgressStore.get()).toBeNull();
  });
});
