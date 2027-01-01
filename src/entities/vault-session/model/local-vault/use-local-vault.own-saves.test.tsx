import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { installInvoke as installInvokeCalls, resetTauriApiMock } from '@/tests/helpers/tauri-invoke-calls';

const tauriApiMock = vi.hoisted(() => ({ runtimeAvailable: false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: tauriApiMock.invoke, isTauri: () => tauriApiMock.runtimeAvailable }));
vi.mock('@/entities/local-fs-handle', () => ({
  CURRENT_LOCAL_FS_HANDLE_ID: 'current',
  getLocalFsHandle: async () => undefined,
  listRecentLocalFsHandles: async () => [],
  putLocalFsHandle: async () => undefined,
  touchLocalFsHandle: async () => undefined,
  recordLocalFsHandleContents: async () => undefined,
  verifyHandlePermission: async () => 'granted',
}));
vi.mock('@/entities/vault-session/model/held-folder/held-open', async (importOriginal) =>
  (await import('@/tests/helpers/fake-held-open')).fakedHeldOpenModule(importOriginal));

import { heldOpens } from '@/tests/helpers/fake-held-open';
import { useLocalVaultInternal } from './use-local-vault';

const missing = async () => {
  throw new DOMException('missing', 'NotFoundError');
};

const vault: LocalFsHandleRecord = {
  id: 'current',
  handle: { kind: 'directory', name: 'vault', rootPath: '/vault', getDirectoryHandle: missing, getFileHandle: missing } as unknown as FileSystemDirectoryHandle,
  desktopRootPath: '/vault',
  name: 'vault',
  createdAt: 1,
  lastAccessedAt: 1,
};

const folderAt = (mtime: number) => ({
  manifest: {
    version: '1',
    generatedAt: '',
    docs: [{ slug: 'elements/a', path: 'elements/a.md', mtime }],
    backlinkSources: {},
    tags: {},
    tree: { name: 'root', path: '', type: 'dir' as const },
  } as never,
  fileHandles: new Map([['elements/a', {} as FileSystemFileHandle]]),
});

/** The open vault, with `save` as what Rust does at a changed property. */
async function openVault(save: () => unknown) {
  installInvokeCalls(tauriApiMock, ({ command, args }) => {
    if (command === 'vault_edit_frontmatter') return save();
    if (command === 'vault_edit_check_text') return (args as { text: string }).text;
    return command === 'vault_path_exists' ? true : { kind: 'absent' };
  });
  heldOpens.read.mockResolvedValue(folderAt(1));
  const hook = renderHook(() => useLocalVaultInternal());
  await vi.waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
  await act(async () => {
    await hook.result.current.openRecent(vault);
  });
  expect(hook.result.current.status).toBe('loaded');
  return hook;
}

/** What the notice of outside changes does with a note it sees changed. */
const isOwn = (hook: Awaited<ReturnType<typeof openVault>>) =>
  hook.result.current.consumeSelfWrittenSlugs(new Set(['elements/a'])).has('elements/a');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  vi.useRealTimers();
  heldOpens.reset();
  resetTauriApiMock(tauriApiMock);
});

describe('a save Rust makes and tells before it answers', () => {
  it('is known as the app\'s own when its revision arrives, and hides no later change', async () => {
    let wasOwnOnArrival: boolean | null = null;
    const hook = await openVault(() => {
      act(() => heldOpens.opens[0]!.tell(folderAt(2), ['elements/a']));
      wasOwnOnArrival = isOwn(hook);
      return { written: ['elements/a'], referrers: [] };
    });
    await act(async () => {
      await hook.result.current.updateFrontmatter('elements/a', { title: 'B' }, { expectedMtime: 1 });
    });
    expect(wasOwnOnArrival).toBe(true);
    expect(hook.result.current.selfEditTimestamps.has('elements/a')).toBe(true);

    act(() => heldOpens.opens[0]!.tell(folderAt(3)));
    expect(isOwn(hook)).toBe(false);
  });

  it('shows a note saved whole at once, with no wait for the watcher, and hides no later change', async () => {
    const hook = await openVault(() => null);
    // Rust finds the note by looking at the disk, so nothing in what it tells names it the app's own.
    heldOpens.check.mockImplementation(async (open) => {
      act(() => open.tell(folderAt(2)));
      expect(isOwn(hook)).toBe(true);
    });
    const text = 'A';
    const write = vi.fn();
    Object.assign(hook.result.current.fileHandles.get('elements/a')!, {
      getFile: async () => new File([text], 'a.md', { lastModified: 1 }),
      createWritable: async () => ({ write, close: async () => undefined }),
    });
    let isSaved = false;
    await act(async () => {
      void hook.result.current.saveDoc('elements/a', 'B', { expectedText: text }).then(() => { isSaved = true; });
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(write).toHaveBeenCalledExactlyOnceWith('B');
    expect(isSaved).toBe(true);
    act(() => heldOpens.opens[0]!.tell(folderAt(3)));
    expect(isOwn(hook)).toBe(false);
  });

  it('is no edit of the person once Undo has put the note back', async () => {
    const hook = await openVault(() => null);
    Object.assign(hook.result.current.fileHandles.get('elements/a')!, {
      getFile: async () => new File(['A'], 'a.md', { lastModified: 1 }),
      createWritable: async () => ({ write: vi.fn(), close: async () => undefined }),
    });
    const save = (seen: { isEdit?: boolean }) => act(async () => {
      void hook.result.current.saveDoc('elements/a', 'B', { expectedText: 'A', ...seen });
      await vi.advanceTimersByTimeAsync(3_000);
    });
    await save({});
    expect(hook.result.current.selfEditTimestamps.has('elements/a')).toBe(true);
    await save({ isEdit: false });
    expect(hook.result.current.selfEditTimestamps.has('elements/a')).toBe(false);
  });

  it('returns with no wait for a second revision', async () => {
    const hook = await openVault(() => {
      const saved = folderAt(2);
      heldOpens.read.mockResolvedValue(saved);
      act(() => heldOpens.opens[0]!.tell(saved, ['elements/a']));
      return { written: ['elements/a'], referrers: [] };
    });
    let isSaved = false;
    await act(async () => {
      void hook.result.current.updateFrontmatter('elements/a', { title: 'B' }, { expectedMtime: 1 }).then(() => {
        isSaved = true;
      });
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(isSaved).toBe(true);
  });

  it('waits for a revision that arrives after the answer', async () => {
    const hook = await openVault(() => ({ written: ['elements/a'], referrers: [] }));
    let isSaved = false;
    await act(async () => {
      void hook.result.current.updateFrontmatter('elements/a', { title: 'B' }, { expectedMtime: 1 }).then(() => {
        isSaved = true;
      });
      await vi.advanceTimersByTimeAsync(50);
    });
    // The folder reads as it was, so the screen has nothing of the save to show yet.
    expect(isSaved).toBe(false);
    await act(async () => {
      heldOpens.opens[0]!.tell(folderAt(2), ['elements/a']);
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(isSaved).toBe(true);
  });
});
