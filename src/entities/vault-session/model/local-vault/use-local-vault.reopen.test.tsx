import { act, renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import type { OpenedFolder } from '@/shared/lib/open-vault/tree-facts-protocol';

/**
 * Desktop regression — reopening a recent vault failed silently.
 *
 * It catches two defects:
 *  1. A Tauri `invoke` rejects a `#[command]`'s `Err(String)` as **a string**, but the old catch read
 *     `err instanceof Error ? err.message : null`, so every desktop FS failure became null and was
 *     silenced behind a generic banner. The cause string must now survive as `errorMessage`.
 *  2. When the folder at a stored absolute path has moved or been deleted, a preflight classifies it
 *     as 'path-missing' and produces readable guidance, rather than blowing up as a raw io error
 *     inside load.
 */

const PLAIN = vi.hoisted((): OpenedFolder => ({ projectRoot: null, map: null, mapElsewhere: null, holdsConcepts: false, isCode: false, atlasTaken: false }));
const tauri = vi.hoisted(() => ({
  tauriVaultPathExists: vi.fn(async () => true),
  readPickedFolder: vi.fn<(rootPath: string) => Promise<OpenedFolder>>(async () => PLAIN),
  createTauriVaultHandle: vi.fn((rootPath: string, name?: string) => ({
    kind: 'directory' as const,
    name: name ?? rootPath.split('/').pop() ?? rootPath,
    rootPath,
  })),
  getTauriVaultRootPath: vi.fn(
    (h: { rootPath?: string }) => h?.rootPath,
  ),
  pickTauriVaultDirectory: vi.fn(),
}));

const store = vi.hoisted(() => ({
  getLocalFsHandle: vi.fn<() => Promise<LocalFsHandleRecord | undefined>>(
    async () => undefined,
  ),
  listRecentLocalFsHandles: vi.fn(async () => [] as LocalFsHandleRecord[]),
  putLocalFsHandle: vi.fn(async () => {}),
  touchLocalFsHandle: vi.fn(async () => {}),
  forgetRecentLocalFsHandle: vi.fn(async () => {}),
  deleteLocalFsHandle: vi.fn(async () => {}),
  verifyHandlePermission: vi.fn<() => Promise<PermissionState>>(
    async () => 'granted',
  ),
}));

vi.mock('@/shared/lib/open-vault/tauri-open-vault-tree-facts', async (importOriginal) => ({ ...(await importOriginal<object>()), ...tauri }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-handle', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-location', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({ ...(await importOriginal<object>()), ...tauri }));

vi.mock('@/entities/local-fs-handle', () => ({
  CURRENT_LOCAL_FS_HANDLE_ID: 'current',
  ...store,
}));

vi.mock('@/entities/vault-session/model/held-folder/held-open', async (importOriginal) =>
  (await import('@/tests/helpers/fake-held-open')).fakedHeldOpenModule(importOriginal));

import { heldOpens, type FakeFolderRead } from '@/tests/helpers/fake-held-open';
import { answerAskedClose, askedClose, useUnsavedText } from '@/shared/lib/navigation/unsaved-text';
import { useLocalVaultInternal } from './use-local-vault';

function desktopRecord(): LocalFsHandleRecord {
  const rootPath = '/Users/dana/side-project/ontology-atlas/docs/ontology';
  return {
    id: 'current',
    handle: { kind: 'directory', name: 'ontology', rootPath } as unknown as FileSystemDirectoryHandle,
    desktopRootPath: rootPath,
    name: 'ontology',
    createdAt: 1,
    lastAccessedAt: 1,
  };
}

function projectRootRecord(): LocalFsHandleRecord {
  const rootPath = '/Users/dana/work/project';
  return {
    id: 'current',
    handle: { kind: 'directory', name: 'project', rootPath } as unknown as FileSystemDirectoryHandle,
    desktopRootPath: rootPath,
    name: 'project',
    createdAt: 1,
    lastAccessedAt: 1,
  };
}

function successfulBuild(): FakeFolderRead {
  return {
    manifest: {
      version: '1',
      generatedAt: '',
      docs: [],
      backlinkSources: {},
      tags: {},
      tree: { name: 'root', path: '', type: 'dir' as const },
    } as never,
  };
}

async function mountHook() {
  const hook = renderHook(() => useLocalVaultInternal());
  // Wait until the mount's IDB restore effect finishes and restoreAttempted turns true.
  await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
  return hook;
}

beforeEach(() => {
  tauri.tauriVaultPathExists.mockResolvedValue(true);
  tauri.readPickedFolder.mockResolvedValue(PLAIN);
  store.getLocalFsHandle.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.clearAllMocks();
  heldOpens.reset();
});

describe('useLocalVaultInternal: reopening a recent vault on desktop', () => {
  it('builds only the map inside even when a recent project root is opened', async () => {
    tauri.readPickedFolder.mockResolvedValue({ ...PLAIN, map: 'atlas' });
    heldOpens.read.mockResolvedValue(successfulBuild());
    const hook = await mountHook();

    await act(async () => {
      await hook.result.current.openRecent(projectRootRecord());
    });

    expect(hook.result.current.status).toBe('loaded');
    expect(heldOpens.read).toHaveBeenCalledWith(
      expect.objectContaining({ rootPath: '/Users/dana/work/project/atlas' }),
      '/Users/dana/work/project/atlas',
      expect.anything(),
    );
    expect(store.putLocalFsHandle).toHaveBeenCalledWith(
      expect.objectContaining({
        desktopRootPath: '/Users/dana/work/project/atlas',
        name: 'project',
      }),
    );
    expect(hook.result.current.openedInsidePickedFolder).toBe('/Users/dana/work/project');
  });

  it('corrects an older project-root record to its atlas child on app start restore and builds only that', async () => {
    store.getLocalFsHandle.mockResolvedValue(projectRootRecord());
    tauri.readPickedFolder.mockResolvedValue({ ...PLAIN, map: 'atlas' });
    heldOpens.read.mockResolvedValue(successfulBuild());

    const hook = renderHook(() => useLocalVaultInternal());

    await waitFor(() => expect(hook.result.current.status).toBe('loaded'));
    expect(heldOpens.read).toHaveBeenCalledWith(
      expect.objectContaining({ rootPath: '/Users/dana/work/project/atlas' }),
      '/Users/dana/work/project/atlas',
      expect.anything(),
    );
    expect(store.putLocalFsHandle).toHaveBeenCalledWith(
      expect.objectContaining({ desktopRootPath: '/Users/dana/work/project/atlas' }),
    );
    expect(hook.result.current.openedInsidePickedFolder).toBe('/Users/dana/work/project');
  });

  it('restores the previous state when folder selection is cancelled while the existing vault awaits permission', async () => {
    store.getLocalFsHandle.mockResolvedValue(desktopRecord());
    store.verifyHandlePermission.mockResolvedValue('prompt');
    tauri.pickTauriVaultDirectory.mockResolvedValue(null);
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.status).toBe('permission-needed'));

    await act(async () => {
      await hook.result.current.open();
    });

    expect(hook.result.current.status).toBe('permission-needed');
    expect(hook.result.current.errorMessage).toBeNull();
    expect(heldOpens.read).not.toHaveBeenCalled();
  });

  it('asks before another folder takes unsaved text away, and opens nothing when the person stays', async () => {
    heldOpens.read.mockResolvedValue(successfulBuild());
    const hook = await mountHook();
    const form = renderHook(() => useUnsavedText(true));

    let result: Promise<{ opened: boolean }>;
    act(() => void (result = hook.result.current.openRecent(desktopRecord())));
    expect(askedClose()).not.toBeNull();
    await act(async () => {
      answerAskedClose(false);
      expect((await result).opened).toBe(false);
    });
    expect(heldOpens.read).not.toHaveBeenCalled();

    await act(async () => {
      const again = hook.result.current.openRecent(desktopRecord());
      answerAskedClose(true);
      expect((await again).opened).toBe(true);
    });
    expect(hook.result.current.status).toBe('loaded');
    form.unmount();
  });

  it('classifies a vanished saved folder as path-missing and never attempts a manifest build', async () => {
    tauri.tauriVaultPathExists.mockResolvedValue(false);
    const hook = await mountHook();

    await act(async () => {
      await hook.result.current.openRecent(desktopRecord());
    });

    expect(hook.result.current.status).toBe('error');
    expect(hook.result.current.errorCode).toBe('path-missing');
    // With the folder gone it never reaches load (the build) — no raw io error.
    expect(heldOpens.read).not.toHaveBeenCalled();
    expect(store.putLocalFsHandle).not.toHaveBeenCalled();
  });

  it('leaves the open folder open, and answers why, when another one picked from the list is gone', async () => {
    store.getLocalFsHandle.mockResolvedValue(desktopRecord());
    store.verifyHandlePermission.mockResolvedValue('granted');
    heldOpens.read.mockResolvedValue(successfulBuild());
    const hook = await mountHook();
    await waitFor(() => expect(hook.result.current.status).toBe('loaded'));
    const { handle, manifest } = hook.result.current;
    tauri.tauriVaultPathExists.mockResolvedValue(false);

    const answer = await act(() => hook.result.current.openRecent({ ...desktopRecord(), desktopRootPath: '/Users/dana/gone' }));

    expect(answer).toMatchObject({ opened: false, refusal: 'path-missing' });
    expect(hook.result.current).toMatchObject({ status: 'loaded', errorCode: null });
    expect(hook.result.current.handle).toBe(handle);
    expect(hook.result.current.manifest).toBe(manifest);
  });

  it('a present-but-ungranted vault is grant-needed, not path-missing', async () => {
    // The desktop refuses a real folder the user has not re-granted with this code; the
    // folder is there, so the person must re-confirm access, not be told it is gone.
    tauri.tauriVaultPathExists.mockRejectedValue('vault-root-not-granted');
    const hook = await mountHook();

    await act(async () => {
      await hook.result.current.openRecent(desktopRecord());
    });

    expect(hook.result.current.status).toBe('error');
    expect(hook.result.current.errorCode).toBe('grant-needed');
    expect(heldOpens.read).not.toHaveBeenCalled();
  });

  it('a folder chosen in a newer Atlas, whose list this one cannot read, says so', async () => {
    tauri.tauriVaultPathExists.mockRejectedValue('vault-root-not-granted: granted-by-newer-atlas');
    const hook = await mountHook();

    await act(async () => {
      await hook.result.current.openRecent(desktopRecord());
    });

    expect(hook.result.current.status).toBe('error');
    expect(hook.result.current.errorCode).toBe('newer-grants');
    expect(heldOpens.read).not.toHaveBeenCalled();
  });

  it('keeps the cause as errorMessage when the folder exists but the build rejects with a string (Tauri Err(String))', async () => {
    tauri.tauriVaultPathExists.mockResolvedValue(true);
    heldOpens.read.mockRejectedValue(
      'No such file or directory (os error 2)',
    );
    const hook = await mountHook();

    await act(async () => {
      await hook.result.current.openRecent(desktopRecord());
    });

    expect(hook.result.current.status).toBe('error');
    // No silence: a string rejection is not lost to null but surfaced as-is.
    expect(hook.result.current.errorMessage).toBe(
      'No such file or directory (os error 2)',
    );
    expect(hook.result.current.errorCode).toBe('access-failed');
  });

  it('never traps the first screen whatever fails during restore: a folder that exists but cannot be read', async () => {
    store.getLocalFsHandle.mockResolvedValue(desktopRecord());
    store.verifyHandlePermission.mockRejectedValue(
      new Error('Operation not permitted (os error 1)'),
    );

    const hook = renderHook(() => useLocalVaultInternal());

    await waitFor(() =>
      expect(
        hook.result.current.restoreAttempted,
        'restore failed yet the first screen keeps waiting',
      ).toBe(true),
    );
    expect(hook.result.current.status).toBe('error');
    expect(hook.result.current.errorCode).toBe('permission-denied');
    expect(hook.result.current.errorMessage).toBe('Operation not permitted (os error 1)');
  });

  it('forgetting the vanished folder the app start could not reach leaves no folder to restore and no error', async () => {
    store.getLocalFsHandle.mockResolvedValue(desktopRecord());
    store.listRecentLocalFsHandles.mockResolvedValue([desktopRecord()]);
    store.verifyHandlePermission.mockResolvedValue('granted');
    tauri.tauriVaultPathExists.mockResolvedValue(false);
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.errorCode).toBe('path-missing'));

    await act(async () => {
      await hook.result.current.forgetRecent(desktopRecord());
    });

    expect(store.deleteLocalFsHandle).toHaveBeenCalledTimes(1);
    expect(hook.result.current.status).toBe('idle');
    expect(hook.result.current.errorCode).toBeNull();
  });

  it.each([
    ['vanished', () => tauri.tauriVaultPathExists.mockResolvedValue(false)],
    ['no longer permitted', () => tauri.tauriVaultPathExists.mockRejectedValue('vault-root-not-granted')],
  ])('never reports a %s folder that is already off the list, and stops restoring it', async (_, answer) => {
    store.getLocalFsHandle.mockResolvedValue(desktopRecord());
    store.listRecentLocalFsHandles.mockResolvedValue([]);
    store.verifyHandlePermission.mockResolvedValue('granted');
    answer();

    const hook = renderHook(() => useLocalVaultInternal());

    await waitFor(() => expect(store.deleteLocalFsHandle).toHaveBeenCalledTimes(1));
    expect(hook.result.current.status).toBe('idle');
    expect(hook.result.current.errorCode).toBeNull();
  });

  it('forgetting another folder keeps the vanished one reported', async () => {
    store.getLocalFsHandle.mockResolvedValue(desktopRecord());
    store.listRecentLocalFsHandles.mockResolvedValue([desktopRecord()]);
    store.verifyHandlePermission.mockResolvedValue('granted');
    tauri.tauriVaultPathExists.mockResolvedValue(false);
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.errorCode).toBe('path-missing'));

    await act(async () => {
      await hook.result.current.forgetRecent({ ...desktopRecord(), desktopRootPath: '/Users/dana/another' });
    });

    expect(store.deleteLocalFsHandle).not.toHaveBeenCalled();
    expect(hook.result.current.errorCode).toBe('path-missing');
  });

  it('keeps a vanished folder\'s last-used time when the app start cannot reach it', async () => {
    store.getLocalFsHandle.mockResolvedValue(desktopRecord());
    store.listRecentLocalFsHandles.mockResolvedValue([desktopRecord()]);
    store.verifyHandlePermission.mockResolvedValue('granted');
    tauri.tauriVaultPathExists.mockResolvedValue(false);

    const hook = renderHook(() => useLocalVaultInternal());

    await waitFor(() => expect(hook.result.current.errorCode).toBe('path-missing'));
    expect(store.touchLocalFsHandle).not.toHaveBeenCalled();
  });

  it('says an app start stopped by any other system error could not read the folder', async () => {
    store.getLocalFsHandle.mockResolvedValue(desktopRecord());
    store.verifyHandlePermission.mockRejectedValue(new Error('Input/output error (os error 5)'));

    const hook = renderHook(() => useLocalVaultInternal());

    await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
    expect(hook.result.current.errorCode).toBe('access-failed');
  });

  it('stamps the last-used time when the app start reopens a reachable folder', async () => {
    store.getLocalFsHandle.mockResolvedValue(desktopRecord());
    store.verifyHandlePermission.mockResolvedValue('granted');
    heldOpens.read.mockResolvedValue(successfulBuild());

    const hook = renderHook(() => useLocalVaultInternal());

    await waitFor(() => expect(hook.result.current.status).toBe('loaded'));
    expect(store.touchLocalFsHandle).toHaveBeenCalledTimes(1);
  });

  it('still says a folder that vanished rather than being blocked has vanished', async () => {
    // The narrowing must not swallow its neighbour: sending somebody to System Settings to fix a
    // folder that is simply gone is a wrong instruction, and they will follow it and find nothing.
    store.getLocalFsHandle.mockResolvedValue(desktopRecord());
    store.verifyHandlePermission.mockRejectedValue(
      new Error('No such file or directory (os error 2)'),
    );

    const hook = renderHook(() => useLocalVaultInternal());

    await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
    expect(hook.result.current.errorCode).toBe('path-missing');
  });
});
