import { act, renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import type { PickedProjects } from '@/shared/lib/projects-folder/tauri-projects-folder';
import { vaultVectorSource } from '@/shared/lib/vault-folder/vault-vectors/vault-vector-source';

/**
 * Launch path depends only on how many folders still exist: one resumes silently,
 * two or more stop at the chooser. The stored `current` record must survive untouched.
 */

const tauri = vi.hoisted(() => ({
  tauriVaultPathExists: vi.fn(async (_path: string) => true),
  createTauriVaultHandle: vi.fn((rootPath: string) => ({
    kind: 'directory' as const,
    name: rootPath.split('/').pop() ?? rootPath,
    rootPath,
  })),
  getTauriVaultRootPath: vi.fn((h: { rootPath?: string }) => h?.rootPath),
}));
const projects = vi.hoisted(() => ({
  pickProjectsFolder: vi.fn(async (_title: string) => null as PickedProjects | null),
  folderChoices: async () => ({ kind: 'ok', value: { choices: [] } }),
}));

const store = vi.hoisted(() => ({
  getLocalFsHandle: vi.fn<() => Promise<LocalFsHandleRecord | undefined>>(
    async () => undefined,
  ),
  listRecentLocalFsHandles: vi.fn(async () => [] as LocalFsHandleRecord[]),
  putLocalFsHandle: vi.fn(async () => {}),
  recordLocalFsHandleContents: vi.fn(async () => {}),
  touchLocalFsHandle: vi.fn(async () => {}),
  forgetRecentLocalFsHandle: vi.fn(async () => {}),
  deleteLocalFsHandle: vi.fn(async () => {}),
  verifyHandlePermission: vi.fn<() => Promise<PermissionState>>(async () => 'granted'),
}));

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-handle', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-location', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({ ...(await importOriginal<object>()), ...tauri }));
vi.mock('@/shared/lib/projects-folder/tauri-projects-folder', () => projects);
vi.mock('@/entities/local-fs-handle', () => ({
  CURRENT_LOCAL_FS_HANDLE_ID: 'current',
  ...store,
}));
vi.mock('@/entities/vault-session/model/held-folder/held-open', async (importOriginal) =>
  (await import('@/tests/helpers/fake-held-open')).fakedHeldOpenModule(importOriginal));
vi.mock('@/shared/lib/open-vault/tauri-open-vault-tree-facts', async (importOriginal) =>
  (await import('@/tests/helpers/fake-held-open')).fakedMapSummaryModule(importOriginal));
const forgetVaultIndex = vi.hoisted(() => vi.fn(async (_rootPath: string, _staying: readonly string[]) => {}));
const askRemovals = vi.hoisted(() => vi.fn(async (_listed: readonly string[], _removals: readonly string[][]) => 'untold' as const));
vi.mock('@/shared/lib/vault-folder/vault-index/tauri-vault-index', () => ({ forgetVaultIndex, askRemovals }));

import { heldOpens, type FakeFolderRead } from '@/tests/helpers/fake-held-open';
import { leftOpen } from './left-open';
import { useLocalVaultInternal } from './use-local-vault';

function record(name: string, docs = 0, concepts = 0): LocalFsHandleRecord {
  const rootPath = `/Users/dana/vaults/${name}`;
  return {
    id: 'current',
    handle: {
      kind: 'directory',
      name,
      rootPath,
    } as unknown as FileSystemDirectoryHandle,
    desktopRootPath: rootPath,
    name,
    createdAt: 1,
    lastAccessedAt: 1,
    docCount: docs,
    conceptCount: concepts,
    countedAt: 1,
  };
}

function successfulBuild(slug = 'project', docCount = 2): FakeFolderRead {
  return {
    manifest: {
      version: '1',
      generatedAt: '',
      docs: [
        { slug, path: `${slug}.md`, frontmatter: { kind: 'project' } },
        { slug: 'wiki/notes', path: 'wiki/notes.md', frontmatter: {} },
      ],
      backlinkSources: {},
      tags: {},
      tree: { name: 'root', path: '', type: 'dir' as const },
      contents: { docCount, conceptCount: 1, folderKind: 'code' },
    } as never,
  };
}

beforeEach(() => {
  leftOpen.note(false);
  tauri.tauriVaultPathExists.mockResolvedValue(true);
  store.getLocalFsHandle.mockResolvedValue(undefined);
  store.listRecentLocalFsHandles.mockResolvedValue([]);
  heldOpens.read.mockResolvedValue(successfulBuild());
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

describe('obsolete vault reads', () => {
  it.each([
    ['replace', 'complete'], ['replace', 'fail'], ['close', 'complete'], ['close', 'fail'],
  ] as const)('does not publish a delayed load after %s when it later %s', async (action, outcome) => {
    const a = record('A');
    const b = record('B');
    const started = deferred<void>();
    const delayed = deferred<ReturnType<typeof successfulBuild>>();
    heldOpens.read.mockImplementationOnce(() => {
      started.resolve();
      return delayed.promise;
    });
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
    let pending!: ReturnType<typeof hook.result.current.openRecent>;
    await act(async () => { pending = hook.result.current.openRecent(a); await started.promise; });
    await act(async () => {
      if (action === 'replace') await hook.result.current.openRecent(b);
      else await hook.result.current.close();
    });
    await act(async () => {
      if (outcome === 'complete') delayed.resolve(successfulBuild('project', 9));
      else delayed.reject(new Error('Obsolete folder read failed'));
      expect((await pending).opened).toBe(false);
    });
    expect(hook.result.current.handle).toBe(action === 'replace' ? b.handle : null);
    expect(hook.result.current.status).toBe(action === 'replace' ? 'loaded' : 'idle');
    // The folder opened instead may still be writing its own counts.
    if (action === 'replace') await waitFor(() => expect(store.recordLocalFsHandleContents).toHaveBeenCalledTimes(1));
    expect(store.recordLocalFsHandleContents).not.toHaveBeenCalledWith(expect.objectContaining({ docCount: 9 }));
    hook.unmount();
  });

  it('does not publish counts or report an open after unmount', async () => {
    const started = deferred<void>();
    const delayed = deferred<ReturnType<typeof successfulBuild>>();
    heldOpens.read.mockImplementationOnce(() => {
      started.resolve();
      return delayed.promise;
    });
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
    let pending!: ReturnType<typeof hook.result.current.openRecent>;
    await act(async () => { pending = hook.result.current.openRecent(record('A')); await started.promise; });
    hook.unmount();
    delayed.resolve(successfulBuild());
    expect((await pending).opened).toBe(false);
    expect(store.recordLocalFsHandleContents).not.toHaveBeenCalled();
  });

  it.each([true, false])('ignores an obsolete folder preflight returning %s', async (exists) => {
    const a = record('A');
    const b = record('B');
    const started = deferred<void>();
    const delayed = deferred<boolean>();
    tauri.tauriVaultPathExists.mockImplementationOnce(() => { started.resolve(); return delayed.promise; });
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
    let pending!: ReturnType<typeof hook.result.current.openRecent>;
    await act(async () => { pending = hook.result.current.openRecent(a); await started.promise; });
    await act(async () => { await hook.result.current.openRecent(b); });
    await act(async () => { delayed.resolve(exists); expect((await pending).opened).toBe(false); });
    expect(hook.result.current.handle).toBe(b.handle);
    expect(hook.result.current.status).toBe('loaded');
    expect(heldOpens.read.mock.calls.map(([handle]) => handle)).toEqual([b.handle]);
    hook.unmount();
  });

  it.each(['refresh', 'syncWithDisk'] as const)('ignores an obsolete check from %s that answers after another folder opened', async (method) => {
    const a = record('A');
    const b = record('B');
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
    await act(async () => { await hook.result.current.openRecent(a); });
    const started = deferred<void>();
    await act(async () => { await hook.result.current[method](); });
    const delayed = deferred<void>();
    heldOpens.check.mockImplementationOnce(() => { started.resolve(); return delayed.promise; });
    let pending!: Promise<void | boolean>;
    await act(async () => { pending = hook.result.current[method](); await started.promise; });
    await act(async () => { await hook.result.current.openRecent(b); });
    await act(async () => { delayed.resolve(); await pending; });
    expect(hook.result.current.handle).toBe(b.handle);
    expect(heldOpens.opens.map((open) => open.root)).toEqual([a.handle, b.handle]);
    hook.unmount();
  });

  it('does not let a delayed restore replace an explicitly opened folder', async () => {
    const delayed = deferred<LocalFsHandleRecord | undefined>();
    store.getLocalFsHandle.mockReturnValueOnce(delayed.promise);
    const hook = renderHook(() => useLocalVaultInternal());
    const b = record('B');
    await act(async () => { await hook.result.current.openRecent(b); });
    await act(async () => { delayed.resolve(record('A')); });
    await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
    expect(hook.result.current.handle).toBe(b.handle);
    expect(heldOpens.read).toHaveBeenCalledTimes(1);
    hook.unmount();
  });

  it('opens a folder closed and chosen again from nothing', async () => {
    const a = record('A');
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
    await act(async () => { await hook.result.current.openRecent(a); });
    await act(async () => { await hook.result.current.close(); });
    await act(async () => { await hook.result.current.openRecent(a); });
    expect(heldOpens.opens).toHaveLength(2);
    expect(heldOpens.opens[0]!.closed).toBe(true);
    hook.unmount();
  });

  it('lets an explicit pending picker win over a delayed boot restore', async () => {
    const restoring = deferred<LocalFsHandleRecord | undefined>();
    const picking = deferred<PickedProjects>();
    const started = deferred<void>();
    store.getLocalFsHandle.mockReturnValueOnce(restoring.promise);
    projects.pickProjectsFolder.mockImplementationOnce(() => { started.resolve(); return picking.promise; });
    const hook = renderHook(() => useLocalVaultInternal());
    const b = record('B');
    let pending!: ReturnType<typeof hook.result.current.open>;
    await act(async () => { pending = hook.result.current.open(); await started.promise; });
    await act(async () => { restoring.resolve(record('A')); });
    await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
    await act(async () => { picking.resolve({ folder: b.desktopRootPath!, isOpen: false }); await pending; });
    expect(heldOpens.read, 'the folder of the last launch opened under the picker').not.toHaveBeenCalled();
    await act(async () => { expect((await hook.result.current.openAt(b.desktopRootPath!, { isOfChoice: false })).opened).toBe(true); });
    expect(hook.result.current.handle).toEqual(tauri.createTauriVaultHandle(b.desktopRootPath!));
    expect(heldOpens.read).toHaveBeenCalledTimes(1);
    hook.unmount();
  });

  it.each(['openAt', 'openRecent'] as const)('does not report success from %s after close during recent-list readback', async (method) => {
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
    const started = deferred<void>();
    const delayed = deferred<LocalFsHandleRecord[]>();
    store.listRecentLocalFsHandles.mockImplementationOnce(() => { started.resolve(); return delayed.promise; });
    const a = record('A');
    let pending!: ReturnType<typeof hook.result.current.open>;
    await act(async () => {
      pending = method === 'openAt' ? hook.result.current.openAt(a.desktopRootPath!, { isOfChoice: false }) : hook.result.current.openRecent(a);
      await started.promise;
    });
    await act(async () => { await hook.result.current.close(); });
    await act(async () => { delayed.resolve([]); expect((await pending).opened).toBe(false); });
    expect(hook.result.current.status).toBe('idle');
    hook.unmount();
  });

  it('closes the read session even when deleting saved metadata fails', async () => {
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
    await act(async () => { await hook.result.current.openRecent(record('A')); });
    store.deleteLocalFsHandle.mockRejectedValueOnce(new Error('Fixture metadata failure'));
    await act(async () => { await expect(hook.result.current.close()).rejects.toThrow('Fixture metadata failure'); });
    expect(hook.result.current.handle).toBeNull();
    expect(hook.result.current.status).toBe('idle');
    hook.unmount();
  });

  it('opens the folder again on a refresh after Rust reported it could not read it', async () => {
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
    await act(async () => { await hook.result.current.openRecent(record('A')); });
    act(() => heldOpens.opens[0]!.fail('read-failed'));
    expect(hook.result.current.status).toBe('error');
    await act(async () => { await hook.result.current.refresh(); });
    expect(hook.result.current.status).toBe('loaded');
    expect(heldOpens.opens).toHaveLength(2);
    hook.unmount();
  });

});

afterEach(() => {
  vi.clearAllMocks();
  heldOpens.reset();
});

describe('taking a folder off the list', () => {
  it("deletes that folder's search index and its search-by-meaning choice with it", async () => {
    vaultVectorSource.write('/Users/dana/vaults/old-notes', { kind: 'builtin' });
    vaultVectorSource.write('/Users/dana/vaults/kept', { kind: 'builtin' });
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.status).not.toBe('restoring'));
    await act(() => hook.result.current.forgetRecent([record('old-notes'), record('archive')]));
    expect(forgetVaultIndex.mock.calls.map(([root]) => root)).toEqual(['/Users/dana/vaults/old-notes', '/Users/dana/vaults/archive']);
    expect(vaultVectorSource.read('/Users/dana/vaults/old-notes')).toBeNull();
    expect(vaultVectorSource.read('/Users/dana/vaults/kept')).not.toBeNull();
  });

  it('names the folders that stay, less those already off the list', async () => {
    store.listRecentLocalFsHandles.mockResolvedValue(['old-notes', 'archive', 'kept'].map((name) => record(name)));
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.status).not.toBe('restoring'));
    await act(() => hook.result.current.forgetRecent([record('old-notes'), record('archive')]));
    expect(forgetVaultIndex.mock.calls.map(([, staying]) => staying)).toEqual([
      ['/Users/dana/vaults/archive', '/Users/dana/vaults/kept'],
      ['/Users/dana/vaults/kept'],
    ]);
  });

  it('asks what a removal takes by the same list the removal goes by', async () => {
    store.listRecentLocalFsHandles.mockResolvedValue(['old-notes', 'kept'].map((name) => record(name)));
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.status).not.toBe('restoring'));
    await act(() => hook.result.current.tellRemovals([[record('old-notes')]]));
    await act(() => hook.result.current.forgetRecent(record('old-notes')));
    expect(askRemovals.mock.calls).toEqual([[['/Users/dana/vaults/old-notes', '/Users/dana/vaults/kept'], [['/Users/dana/vaults/old-notes']]]]);
    expect(forgetVaultIndex).toHaveBeenCalledExactlyOnceWith('/Users/dana/vaults/old-notes', ['/Users/dana/vaults/kept']);
  });

  it('takes the row off but says so when no permission of the folder is found', async () => {
    forgetVaultIndex.mockRejectedValueOnce('folder-permission-not-found: no recorded folder grants it');
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.status).not.toBe('restoring'));
    await act(async () => {
      await expect(hook.result.current.forgetRecent(record('old-notes'))).rejects.toMatchObject({ onNewerList: [], others: [], permissionNotFound: [record('old-notes')] });
    });
    expect(store.forgetRecentLocalFsHandle).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['folder-list-not-saved: the disk is full', { onNewerList: [], others: [record('old-notes')] }],
    ['folder-list-newer: a newer Atlas wrote the record', { onNewerList: [record('old-notes')], others: [] }],
    ['folder-traces-not-deleted: in use', { onNewerList: [], others: [record('old-notes')] }],
  ])('keeps the folder listed and says so when the app refuses with %s', async (refusal, stillListed) => {
    vaultVectorSource.write('/Users/dana/vaults/old-notes', { kind: 'builtin' });
    forgetVaultIndex.mockRejectedValueOnce(refusal);
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.status).not.toBe('restoring'));
    await act(async () => {
      await expect(hook.result.current.forgetRecent(record('old-notes'))).rejects.toMatchObject(stillListed);
    });
    expect(store.forgetRecentLocalFsHandle).not.toHaveBeenCalled();
    expect(vaultVectorSource.read('/Users/dana/vaults/old-notes')).not.toBeNull();
  });

  it('takes a picked folder off with every choice that has no other row, and keeps its row on any refusal', async () => {
    const [shop, blog, kept] = ['dev/shop', 'dev/blog', 'dev'].map((name) => record(name));
    const row = { ...shop!, choice: { folder: '/Users/dana/vaults/dev', name: 'dev', count: 2, alsoIn: ['/Users/dana/vaults/dev/shop'], records: [shop!, blog!] } };
    store.listRecentLocalFsHandles.mockResolvedValue([shop!, blog!, kept!]);
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.status).not.toBe('restoring'));
    forgetVaultIndex.mockRejectedValueOnce('the index folder is in use');
    await act(async () => {
      await expect(hook.result.current.forgetRecent(row)).rejects.toMatchObject({ others: [row] });
    });
    expect(store.forgetRecentLocalFsHandle).not.toHaveBeenCalled();
    forgetVaultIndex.mockClear();
    await act(() => hook.result.current.forgetRecent(row));
    // The folder itself, opened as one, has a row of its own that stays.
    const staying = ['/Users/dana/vaults/dev'];
    expect(forgetVaultIndex.mock.calls).toEqual([['/Users/dana/vaults/dev', staying], ['/Users/dana/vaults/dev/shop', staying]]);
    expect(store.forgetRecentLocalFsHandle.mock.calls).toEqual([[shop], [blog]]);
  });

  it('takes the other folders off and reads the list again when one of several is refused', async () => {
    forgetVaultIndex.mockRejectedValueOnce('folder-list-newer: a newer Atlas wrote the record');
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.status).not.toBe('restoring'));
    store.listRecentLocalFsHandles.mockClear();
    await act(async () => {
      await expect(hook.result.current.forgetRecent([record('kept'), record('gone')])).rejects.toMatchObject({ onNewerList: [record('kept')], others: [] });
    });
    expect(store.forgetRecentLocalFsHandle.mock.calls).toEqual([[record('gone')]]);
    expect(store.listRecentLocalFsHandles).toHaveBeenCalled();
  });

  it('lets the folder go when only its search index could not be deleted', async () => {
    forgetVaultIndex.mockRejectedValueOnce('could not delete the index');
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.status).not.toBe('restoring'));
    await act(() => hook.result.current.forgetRecent(record('old-notes')));
    expect(store.forgetRecentLocalFsHandle).toHaveBeenCalledTimes(1);
  });
});

describe('useLocalVaultInternal launch path', () => {
  it('resumes without asking when exactly one folder is known', async () => {
    const only = record('atlas');
    store.getLocalFsHandle.mockResolvedValue(only);
    store.listRecentLocalFsHandles.mockResolvedValue([only]);

    const hook = renderHook(() => useLocalVaultInternal());

    await waitFor(() => expect(hook.result.current.status).toBe('loaded'));
    expect(hook.result.current.awaitingVaultChoice).toBe(false);
    expect(heldOpens.read).toHaveBeenCalledTimes(1);
  });

  it('resumes without asking where a project and the map made in it are all that is known', async () => {
    const map = { ...record('shop'), desktopRootPath: '/work/shop/atlas' };
    store.getLocalFsHandle.mockResolvedValue(map);
    store.listRecentLocalFsHandles.mockResolvedValue([map, { ...record('shop-as-it-is'), desktopRootPath: '/work/shop' }]);

    const hook = renderHook(() => useLocalVaultInternal());

    await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
    expect(hook.result.current.awaitingVaultChoice).toBe(false);
  });

  it('stops at the chooser when two folders are known, and reads neither', async () => {
    const current = record('atlas');
    store.getLocalFsHandle.mockResolvedValue(current);
    store.listRecentLocalFsHandles.mockResolvedValue([current, record('atlas-old')]);

    const hook = renderHook(() => useLocalVaultInternal());

    await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
    expect(hook.result.current.awaitingVaultChoice).toBe(true);
    // 'idle' rather than an error or a permission prompt: nothing failed and nothing is
    // missing. This is the state `shouldShowDesktopVaultWelcome` already renders the folder
    // screen for, which is how the chooser that was always built becomes reachable.
    expect(hook.result.current.status).toBe('idle');
    expect(hook.result.current.manifest).toBeNull();
    // Not one folder was walked. Loading the last one "just in case" would spend a full
    // vault read on a folder the person may not have picked, and would then have to be
    // thrown away.
    expect(heldOpens.read).not.toHaveBeenCalled();
  });

  it('reopens the last folder with two known when the launch setting says so', async () => {
    const current = record('atlas');
    store.getLocalFsHandle.mockResolvedValue(current);
    store.listRecentLocalFsHandles.mockResolvedValue([current, record('atlas-old')]);
    window.localStorage.setItem('ontology-atlas:launch-folder:v1', 'last');

    const hook = renderHook(() => useLocalVaultInternal());

    await waitFor(() => expect(hook.result.current.status).toBe('loaded'));
    expect(hook.result.current.awaitingVaultChoice).toBe(false);
    window.localStorage.removeItem('ontology-atlas:launch-folder:v1');
  });

  it('returns to the open folder without asking when only the window was closed', async () => {
    const current = record('atlas');
    store.getLocalFsHandle.mockResolvedValue(current);
    store.listRecentLocalFsHandles.mockResolvedValue([current, record('atlas-old')]);
    window.localStorage.setItem('ontology-atlas:launch-folder:v1', 'ask');
    Object.defineProperty(window, 'atlasReturns', { value: { hadFolder: true, installedUpdate: null }, configurable: true });

    const hook = renderHook(() => useLocalVaultInternal());

    await waitFor(() => expect(hook.result.current.status).toBe('loaded'));
    expect(hook.result.current.awaitingVaultChoice).toBe(false);
    window.localStorage.removeItem('ontology-atlas:launch-folder:v1');
    Reflect.deleteProperty(window, 'atlasReturns');
  });

  it('opens the folder again after a page outside the app, where a launch would ask', async () => {
    const current = record('atlas');
    store.getLocalFsHandle.mockResolvedValue(current);
    store.listRecentLocalFsHandles.mockResolvedValue([current, record('atlas-old')]);
    const before = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(before.result.current.awaitingVaultChoice).toBe(true));
    await act(async () => { await before.result.current.openRecent(current); });
    expect(before.result.current.status).toBe('loaded');
    before.unmount();

    const after = renderHook(() => useLocalVaultInternal());

    await waitFor(() => expect(after.result.current.status).toBe('loaded'));
    expect(after.result.current.awaitingVaultChoice).toBe(false);
    await act(async () => { await after.result.current.close(); });
    await waitFor(() => expect(after.result.current.status).toBe('idle'));
    after.unmount();

    const closed = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(closed.result.current.restoreAttempted).toBe(true));
    expect(closed.result.current.awaitingVaultChoice).toBe(true);
  });

  it('stops at the chooser with one folder known when the launch setting says always ask', async () => {
    const only = record('atlas');
    store.getLocalFsHandle.mockResolvedValue(only);
    store.listRecentLocalFsHandles.mockResolvedValue([only]);
    window.localStorage.setItem('ontology-atlas:launch-folder:v1', 'ask');

    const hook = renderHook(() => useLocalVaultInternal());

    await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
    expect(hook.result.current.awaitingVaultChoice).toBe(true);
    expect(heldOpens.read).not.toHaveBeenCalled();
    window.localStorage.removeItem('ontology-atlas:launch-folder:v1');
  });

  it('resumes without asking when the other known folders no longer exist', async () => {
    const current = record('atlas');
    store.getLocalFsHandle.mockResolvedValue(current);
    store.listRecentLocalFsHandles.mockResolvedValue([current, record('gone-1'), record('gone-2')]);
    tauri.tauriVaultPathExists.mockImplementation(async (path: string) => !path.includes('gone'));

    const hook = renderHook(() => useLocalVaultInternal());

    await waitFor(() => expect(hook.result.current.status).toBe('loaded'));
    expect(hook.result.current.awaitingVaultChoice).toBe(false);
    tauri.tauriVaultPathExists.mockImplementation(async () => true);
  });

  it('keeps the stored current record so the chooser can mark where you were', async () => {
    const current = record('atlas');
    store.getLocalFsHandle.mockResolvedValue(current);
    store.listRecentLocalFsHandles.mockResolvedValue([record('atlas-old'), current]);

    const hook = renderHook(() => useLocalVaultInternal());

    await waitFor(() => expect(hook.result.current.awaitingVaultChoice).toBe(true));
    expect(hook.result.current.storedVaultRecord?.desktopRootPath).toBe(
      '/Users/dana/vaults/atlas',
    );
    // Deferring must not be confused with closing. `close()` deletes the `current` record,
    // which would throw away the answer to "which folder was I in last" - and the chooser's
    // "last open" mark is exactly that answer. The list order cannot stand in for it: this
    // case deliberately puts the stored folder second.
    expect(store.deleteLocalFsHandle).not.toHaveBeenCalled();
  });

  it('ends the choosing state when a folder is opened from the chooser', async () => {
    const current = record('atlas');
    const other = record('atlas-old');
    store.getLocalFsHandle.mockResolvedValue(current);
    store.listRecentLocalFsHandles.mockResolvedValue([current, other]);

    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.awaitingVaultChoice).toBe(true));

    await hook.result.current.openRecent(other);

    await waitFor(() => expect(hook.result.current.status).toBe('loaded'));
    expect(hook.result.current.awaitingVaultChoice).toBe(false);
  });

  it('does not stop when there is no stored folder at all', async () => {
    // A first run has an empty recent list, so the count rule cannot fire. The distinction
    // matters: the same screen appears, but for a different reason, and it must not claim
    // the person is choosing between folders they do not have.
    store.getLocalFsHandle.mockResolvedValue(undefined);
    store.listRecentLocalFsHandles.mockResolvedValue([]);

    const hook = renderHook(() => useLocalVaultInternal());

    await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
    expect(hook.result.current.awaitingVaultChoice).toBe(false);
    expect(hook.result.current.status).toBe('idle');
  });

  it('does not make a load wait for the count to be written', async () => {
    /*
     * `load()` resolving means the manifest is live; an awaited cache write would delay
     * `restoreAttempted`. The write here never settles, like an IndexedDB trip cut off by navigation.
     */
    const only = record('atlas');
    store.getLocalFsHandle.mockResolvedValue(only);
    store.listRecentLocalFsHandles.mockResolvedValue([only]);
    let settleWrite = () => {};
    store.recordLocalFsHandleContents.mockReturnValue(
      new Promise<void>((resolve) => {
        settleWrite = () => resolve();
      }),
    );

    const hook = renderHook(() => useLocalVaultInternal());

    // The manifest goes live regardless - that half was never in doubt.
    await waitFor(() => expect(hook.result.current.status).toBe('loaded'));
    await waitFor(() => expect(store.recordLocalFsHandleContents).toHaveBeenCalled());
    // And the load it belongs to finished, so every caller awaiting it can proceed.
    await waitFor(
      () => expect(hook.result.current.restoreAttempted).toBe(true),
    );
    settleWrite();
  });

  it('records what the folder held once it is actually read', async () => {
    const only = record('atlas');
    store.getLocalFsHandle.mockResolvedValue(only);
    store.listRecentLocalFsHandles.mockResolvedValue([only]);

    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.status).toBe('loaded'));

    // The counts Rust sent with the folder, which is how a chooser row can say what is
    // inside a folder it has not opened.
    await waitFor(() =>
      expect(store.recordLocalFsHandleContents).toHaveBeenCalledWith(expect.objectContaining({
        docCount: 2,
        conceptCount: 1,
        folderKind: 'code',
        // The door's map picture is taken from the same walk, so its census agrees with the row.
        mapSummary: expect.objectContaining({ counts: expect.objectContaining({ project: 1 }) }),
      })),
    );
  });
});
