import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';

/** The hidden files read since the last `clear`, by the path each was asked for. */
const opened = vi.hoisted(() => ({ paths: [] as string[], clear() { this.paths = []; } }));

const tauri = vi.hoisted(() => ({
  tauriVaultPathExists: vi.fn(async () => true),
  listTauriDirectoryNames: vi.fn(async () => [] as string[]),
  createTauriVaultHandle: vi.fn(),
  getTauriVaultRootPath: vi.fn((h: { rootPath?: string }) => h?.rootPath),
  pickTauriVaultDirectory: vi.fn(),
  readTauriVaultTextTail: vi.fn(async (_rootPath: string, path: string) => {
    opened.paths.push(path);
    return '';
  }),
  nativeMapAnalysisRecord: vi.fn(async () => {
    opened.paths.push('.ontology-atlas/map-analysis.jsonl');
    return null;
  }),
}));

const store = vi.hoisted(() => ({
  getLocalFsHandle: vi.fn<() => Promise<LocalFsHandleRecord | undefined>>(async () => undefined),
  listRecentLocalFsHandles: vi.fn(async () => [] as LocalFsHandleRecord[]),
  putLocalFsHandle: vi.fn(async () => {}),
  touchLocalFsHandle: vi.fn(async () => {}),
  forgetRecentLocalFsHandle: vi.fn(async () => {}),
  deleteLocalFsHandle: vi.fn(async () => {}),
  verifyHandlePermission: vi.fn<() => Promise<PermissionState>>(async () => 'granted'),
  recordLocalFsHandleContents: vi.fn(async () => {}),
}));

const docsVault = vi.hoisted(() => ({
  applyVaultChanges: vi.fn(),
  buildLocalManifestWithEntries: vi.fn(),
  rebuildLocalManifestIncremental: vi.fn(),
  computeLocalVaultFingerprintWithStamps: vi.fn(async () => ({ fingerprint: 'fp-0', nativeStamps: null })),
}));

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-handle', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-location', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-map-analysis-record', () => ({
  ABSENT_MAP_ANALYSIS_RECORD: { kind: 'absent' },
  nativeMapAnalysisRecord: tauri.nativeMapAnalysisRecord,
}));
vi.mock('@/entities/local-fs-handle', () => ({ CURRENT_LOCAL_FS_HANDLE_ID: 'current', ...store }));
vi.mock('@/entities/docs-vault', () => docsVault);

import { SIDECAR_PATHS, VAULT_SIDECARS } from './sidecar-paths';
import { useLocalVaultInternal } from './use-local-vault';

function folder(rootPath = '/Users/dana/vault', under = ''): FileSystemDirectoryHandle {
  return {
    kind: 'directory',
    name: rootPath.split('/').pop(),
    rootPath,
    getDirectoryHandle: async (name: string) => folder(rootPath, `${under}${name}/`),
    getFileHandle: async (name: string) => {
      opened.paths.push(`${under}${name}`);
      throw new DOMException('missing', 'NotFoundError');
    },
  } as unknown as FileSystemDirectoryHandle;
}

function snapshot(fingerprint: string, slugs: string[] = []) {
  return {
    build: {
      manifest: {
        version: '1',
        generatedAt: '',
        docs: slugs.map((slug) => ({ slug })),
        backlinksDetail: {},
        tags: {},
        tree: { name: 'root', path: '', type: 'dir' as const },
      },
      fileHandles: new Map(),
      imageHandles: new Map(),
      sourceHandles: new Map(),
      fingerprint,
    },
    entries: [],
  };
}

const edited = { root: '/Users/dana/vault', rescan: false, changes: [{ path: 'notes/a.md', kind: 'file' as const, lastModified: 2, size: 4 }] };

async function openVault() {
  const handle = folder();
  store.getLocalFsHandle.mockResolvedValue({ id: 'current', handle, desktopRootPath: '/Users/dana/vault', name: 'vault', createdAt: 1, lastAccessedAt: 1 });
  const hook = renderHook(() => useLocalVaultInternal());
  await vi.waitFor(() => expect(hook.result.current.status).toBe('loaded'));
  docsVault.computeLocalVaultFingerprintWithStamps.mockClear();
  return hook;
}

beforeEach(() => {
  docsVault.buildLocalManifestWithEntries.mockResolvedValue(snapshot('fp-0'));
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('applying the app watcher\'s changed paths', () => {
  it('patches the open manifest without a fingerprint walk', async () => {
    const hook = await openVault();
    const next = snapshot('fp-1', ['notes/a']);
    docsVault.applyVaultChanges.mockResolvedValue({ kind: 'applied', snapshot: next, dotPaths: [] });

    await act(() => hook.result.current.applyVaultChangeBatch(edited, hook.result.current.handle!));

    expect(docsVault.applyVaultChanges).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ entries: [] }), edited.changes);
    expect(hook.result.current.manifest).toBe(next.build.manifest);
    expect(docsVault.computeLocalVaultFingerprintWithStamps).not.toHaveBeenCalled();
    expect(docsVault.rebuildLocalManifestIncremental).not.toHaveBeenCalled();
  });

  it('rewrites the folder\'s map picture when a change moves a concept without changing the count, and only then', async () => {
    const withDomain = (domain: string) => {
      const next = snapshot('fp-x');
      next.build.manifest.docs = [
        { slug: 'shop', frontmatter: { kind: 'project' } },
        { slug: 'payments', frontmatter: { kind: 'domain' } },
        { slug: 'orders', frontmatter: { kind: 'domain' } },
        { slug: 'refund', frontmatter: { kind: 'capability', domain } },
      ] as never;
      return next;
    };
    docsVault.buildLocalManifestWithEntries.mockResolvedValue(withDomain('payments'));
    const hook = await openVault();
    const written = () => store.recordLocalFsHandleContents.mock.calls.length;
    const afterOpen = written();

    docsVault.applyVaultChanges.mockResolvedValue({ kind: 'applied', snapshot: withDomain('orders'), dotPaths: [] });
    await act(() => hook.result.current.applyVaultChangeBatch(edited, hook.result.current.handle!));
    expect(written()).toBe(afterOpen + 1);

    // The same map again writes nothing.
    docsVault.applyVaultChanges.mockResolvedValue({ kind: 'applied', snapshot: withDomain('orders'), dotPaths: [] });
    await act(() => hook.result.current.applyVaultChangeBatch(edited, hook.result.current.handle!));
    expect(written()).toBe(afterOpen + 1);
  });

  it('falls back to the fingerprint check for a rescan and for paths the delta cannot apply', async () => {
    const hook = await openVault();
    await act(() => hook.result.current.applyVaultChangeBatch({ root: null, rescan: true, changes: [] }, hook.result.current.handle!));
    expect(docsVault.applyVaultChanges).not.toHaveBeenCalled();
    expect(docsVault.computeLocalVaultFingerprintWithStamps).toHaveBeenCalledTimes(1);

    docsVault.applyVaultChanges.mockResolvedValue({ kind: 'rescan' });
    await act(() => hook.result.current.applyVaultChangeBatch(edited, hook.result.current.handle!));
    expect(docsVault.computeLocalVaultFingerprintWithStamps).toHaveBeenCalledTimes(2);
  });

  it('waits for a load in flight and patches the build it commits', async () => {
    const hook = await openVault();
    let finishRebuild: (value: unknown) => void = () => {};
    docsVault.computeLocalVaultFingerprintWithStamps.mockResolvedValue({ fingerprint: 'fp-disk', nativeStamps: null });
    docsVault.rebuildLocalManifestIncremental.mockReturnValue(new Promise((resolve) => { finishRebuild = resolve; }));
    docsVault.applyVaultChanges.mockResolvedValue({ kind: 'unchanged', dotPaths: [] });

    let refreshing: Promise<void> = Promise.resolve();
    let applying: Promise<void> = Promise.resolve();
    await act(async () => {
      refreshing = hook.result.current.refresh();
      await vi.waitFor(() => expect(docsVault.rebuildLocalManifestIncremental).toHaveBeenCalled());
      applying = hook.result.current.applyVaultChangeBatch(edited, hook.result.current.handle!);
    });
    expect(docsVault.applyVaultChanges).not.toHaveBeenCalled();

    const reloaded = snapshot('fp-disk', ['notes/a']);
    await act(async () => {
      finishRebuild(reloaded);
      await Promise.all([refreshing, applying]);
    });
    expect(docsVault.applyVaultChanges).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ build: reloaded.build }), edited.changes);
  });

  it('merges batches that arrive while one is applied into the next delta', async () => {
    const hook = await openVault();
    let finishFirst: (value: unknown) => void = () => {};
    docsVault.applyVaultChanges
      .mockReturnValueOnce(new Promise((resolve) => { finishFirst = resolve; }))
      .mockResolvedValue({ kind: 'unchanged', dotPaths: [] });
    const change = (path: string, lastModified: number) => ({ path, kind: 'file' as const, lastModified, size: 1 });

    await act(async () => {
      const first = hook.result.current.applyVaultChangeBatch({ root: '/Users/dana/vault', rescan: false, changes: [change('a.md', 1)] }, hook.result.current.handle!);
      await vi.waitFor(() => expect(docsVault.applyVaultChanges).toHaveBeenCalledTimes(1));
      void hook.result.current.applyVaultChangeBatch({ root: '/Users/dana/vault', rescan: false, changes: [change('b.md', 1), change('a.md', 2)] }, hook.result.current.handle!);
      void hook.result.current.applyVaultChangeBatch({ root: '/Users/dana/vault', rescan: false, changes: [change('c.md', 1)] }, hook.result.current.handle!);
      finishFirst({ kind: 'unchanged', dotPaths: [] });
      await first;
    });

    expect(docsVault.applyVaultChanges).toHaveBeenCalledTimes(2);
    expect(docsVault.applyVaultChanges.mock.calls[1][2]).toEqual([change('b.md', 1), change('a.md', 2), change('c.md', 1)]);
  });

  it('keeps the same manifest object when a batch changes nothing, as an in-app save\'s echo does', async () => {
    const hook = await openVault();
    const before = hook.result.current.manifest;
    docsVault.applyVaultChanges.mockResolvedValue({ kind: 'unchanged', dotPaths: [] });

    await act(() => hook.result.current.applyVaultChangeBatch(edited, hook.result.current.handle!));

    expect(docsVault.applyVaultChanges).toHaveBeenCalledTimes(1);
    expect(hook.result.current.manifest).toBe(before);
  });

  it('drops a batch watched for the folder the app has since left, queued or late', async () => {
    const hook = await openVault();
    const previous = hook.result.current.handle!;
    let finishFirst: (value: unknown) => void = () => {};
    docsVault.applyVaultChanges.mockReturnValueOnce(new Promise((resolve) => { finishFirst = resolve; }));
    const next = folder('/Users/dana/other');
    docsVault.buildLocalManifestWithEntries.mockResolvedValue(snapshot('fp-other', ['other']));

    let first: Promise<void> = Promise.resolve();
    await act(async () => {
      first = hook.result.current.applyVaultChangeBatch(edited, previous);
      await vi.waitFor(() => expect(docsVault.applyVaultChanges).toHaveBeenCalledTimes(1));
      // A second batch for the old folder waits in the queue while the person switches folders.
      void hook.result.current.applyVaultChangeBatch(edited, previous);
      await hook.result.current.openRecent({ id: 'other', handle: next, desktopRootPath: '/Users/dana/other', name: 'other', createdAt: 2, lastAccessedAt: 2 });
    });
    await vi.waitFor(() => expect(hook.result.current.handle).toBe(next));
    await vi.waitFor(() => expect(hook.result.current.status).toBe('loaded'));
    const otherManifest = hook.result.current.manifest;

    await act(async () => {
      finishFirst({ kind: 'applied', snapshot: snapshot('fp-stale', ['notes/a']), dotPaths: [] });
      await first;
      // And one that arrives after the switch.
      await hook.result.current.applyVaultChangeBatch(edited, previous);
    });

    expect(docsVault.applyVaultChanges).toHaveBeenCalledTimes(1);
    expect(hook.result.current.manifest).toBe(otherManifest);
  });
});

describe('the hidden files the app reads again', () => {
  const allPaths = Object.values(SIDECAR_PATHS).flat().sort();

  /** Every hidden file read after one batch that named `dotPaths` and no document. */
  async function readAfter(hook: Awaited<ReturnType<typeof openVault>>, dotPaths: readonly string[]) {
    docsVault.applyVaultChanges.mockResolvedValue({ kind: 'unchanged', dotPaths });
    opened.clear();
    await act(() => hook.result.current.applyVaultChangeBatch(edited, hook.result.current.handle!));
    return opened.paths.toSorted();
  }

  it('opens no file on a whole load that `SIDECAR_PATHS` does not name, and every one it names', async () => {
    opened.clear();
    await openVault();
    expect(opened.paths.toSorted()).toEqual(allPaths);
  });

  it.each(VAULT_SIDECARS)('reads only the files of %s when an event names one of them', async (sidecar) => {
    const hook = await openVault();
    for (const path of SIDECAR_PATHS[sidecar]) {
      expect(await readAfter(hook, [path])).toEqual([...SIDECAR_PATHS[sidecar]].sort());
    }
  });

  it('reads nothing and redraws nothing for a hidden path no screen reads', async () => {
    const hook = await openVault();
    const before = hook.result.current;
    expect(await readAfter(hook, ['.ontology-atlas/rounds.json', '.claude/skills/x.md', '.ontology-atlas'])).toEqual([]);
    expect(hook.result.current).toBe(before);
  });

  it('reads all of them when the watcher asks for a rescan', async () => {
    const hook = await openVault();
    opened.clear();
    await act(() => hook.result.current.applyVaultChangeBatch({ root: null, rescan: true, changes: [] }, hook.result.current.handle!));
    expect(opened.paths.toSorted()).toEqual(allPaths);
  });
});
