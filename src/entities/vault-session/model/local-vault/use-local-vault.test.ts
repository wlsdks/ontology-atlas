import { act, renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { buildLocalManifestWithEntries } from '@/entities/docs-vault';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';

/**
 * Risk-path coverage for the vault polling/sync layer (`use-local-vault.ts`).
 *
 * This hook is the only path that can overwrite the user's own markdown. The goal is not full code
 * coverage but coverage of **data-loss scenarios**:
 *
 *  A. IDB handle restore on mount — branching by permission state (auto-load vs waiting)
 *  B. the requestPermission recovery flow
 *  C. saveDoc — VaultConflictError when the file no longer holds the save's base text, plus the "nothing was written"
 *     guarantee (pinning the phantom-clean regression from persistence.ts at this layer)
 *  D. updateFrontmatter — the same conflict contract
 *  E. refresh() — fingerprint-based poll merging (an unchanged fingerprint skips the rebuild)
 *  F. auto-refresh on tab focus — the path where a poll detects and merges a disk change
 *  G. createDoc / renameDoc — the guard against silently overwriting an existing file
 */

type VaultBuildResult = Awaited<ReturnType<typeof buildLocalManifestWithEntries>>;
type LocalVaultBuild = VaultBuildResult['build'];

const entitiesMocks = vi.hoisted(() => ({
  buildLocalManifestWithEntries: vi.fn(),
  rebuildLocalManifestIncremental: vi.fn(),
  computeLocalVaultFingerprint: vi.fn(),
}));

vi.mock('@/entities/docs-vault', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/docs-vault')>()),
  buildLocalManifestWithEntries: entitiesMocks.buildLocalManifestWithEntries,
  rebuildLocalManifestIncremental: entitiesMocks.rebuildLocalManifestIncremental,
  computeLocalVaultFingerprint: entitiesMocks.computeLocalVaultFingerprint,
  /* Delegates to `computeLocalVaultFingerprint` so every scenario is steered from one mock value. */
  computeLocalVaultFingerprintWithStamps: async (root: unknown) => ({
    fingerprint: await entitiesMocks.computeLocalVaultFingerprint(root),
    nativeStamps: null,
  }),
}));

const fsHandleMocks = vi.hoisted(() => ({
  getLocalFsHandle: vi.fn(),
  putLocalFsHandle: vi.fn(),
  deleteLocalFsHandle: vi.fn(),
  forgetRecentLocalFsHandle: vi.fn(),
  listRecentLocalFsHandles: vi.fn(),
  touchLocalFsHandle: vi.fn(),
  verifyHandlePermission: vi.fn(),
}));

vi.mock('@/entities/local-fs-handle', () => ({
  CURRENT_LOCAL_FS_HANDLE_ID: 'current',
  getLocalFsHandle: fsHandleMocks.getLocalFsHandle,
  putLocalFsHandle: fsHandleMocks.putLocalFsHandle,
  deleteLocalFsHandle: fsHandleMocks.deleteLocalFsHandle,
  forgetRecentLocalFsHandle: fsHandleMocks.forgetRecentLocalFsHandle,
  listRecentLocalFsHandles: fsHandleMocks.listRecentLocalFsHandles,
  touchLocalFsHandle: fsHandleMocks.touchLocalFsHandle,
  verifyHandlePermission: fsHandleMocks.verifyHandlePermission,
}));

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-location', () => ({
  pickTauriVaultDirectory: vi.fn(),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({
  getTauriVaultRootPath: vi.fn(() => null),
}));

import { useLocalVaultInternal } from './use-local-vault';
import { VaultConflictError } from './vault-identity-guards';
import { ChangedOnDiskError } from '@/shared/lib/vault-folder/native-vault/changed-on-disk';

function emptyManifest() {
  return {
    version: '1',
    generatedAt: '',
    docs: [] as unknown[],
    backlinkSources: {},
    tags: {},
    tree: { name: 'root', path: '', type: 'dir' as const },
  };
}

function manifestWithDoc(slug: string, frontmatter: Record<string, unknown>): LocalVaultBuild['manifest'] {
  return {
    ...emptyManifest(),
    docs: [
      {
        slug,
        path: `${slug}.md`,
        title: String(frontmatter.title ?? slug),
        description: '',
        tags: [],
        frontmatter,
        updatedAt: '',
        linksOut: [],
        mtime: 1000,
      },
    ],
  };
}

function makeBuildResult(
  overrides: Partial<LocalVaultBuild> = {},
): VaultBuildResult {
  const build = {
    manifest: emptyManifest(),
    fileHandles: new Map<string, FileSystemFileHandle>(),
    imageHandles: new Map<string, FileSystemFileHandle>(),
    fingerprint: 'fp-1',
    ...overrides,
  } as LocalVaultBuild;
  return { build, entries: [] };
}

/** The vault root — a minimal stub that deliberately defines neither getFileHandle nor
 * getDirectoryHandle, so sidecar readers (`readAgentConfigStatus` and friends) safely treat it as
 * "no such file". Those paths are already wrapped in try/catch. */
function fakeRootHandle(name = 'vault'): FileSystemDirectoryHandle {
  return { kind: 'directory', name } as unknown as FileSystemDirectoryHandle;
}

/** `bytes` stands for a file that holds them rather than `text`, until something writes it. */
function fakeFileHandle(initial: { text: string; lastModified: number; bytes?: Uint8Array<ArrayBuffer> }) {
  const state = { ...initial };
  const write = vi.fn(async (data: string) => {
    state.text = data;
    state.bytes = undefined;
  });
  const close = vi.fn(async () => {});
  const createWritable = vi.fn(async () => ({ write, close }));
  const getFile = vi.fn(async () => new File([state.bytes ?? state.text], 'doc.md', { lastModified: state.lastModified }));
  const handle = {
    kind: 'file',
    name: 'doc.md',
    getFile,
    createWritable,
  } as unknown as FileSystemFileHandle;
  return { handle, write, close, createWritable, getFile, state };
}

/** ASCII frontmatter, then a body in EUC-KR: bytes that are not UTF-8. */
const NOT_UTF8 = Uint8Array.from([
  ...new TextEncoder().encode('---\nkind: capability\ntitle: Legacy\n---\n\n'),
  0xb0,
  0xe1,
  0x0a,
]);

function makeRecord(handle: FileSystemDirectoryHandle): LocalFsHandleRecord {
  return {
    id: 'current',
    handle,
    name: handle.name,
    createdAt: 0,
    lastAccessedAt: 0,
  };
}

afterEach(() => {
  vi.clearAllMocks();
  // Reset the defaults for every test, so a test that does not override explicitly never depends on
  // mock residue from the previous one.
  fsHandleMocks.listRecentLocalFsHandles.mockResolvedValue([]);
  fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
});

describe('useLocalVaultInternal — forgetRecent', () => {
  it('forgets several folders with one read-back and nothing else', async () => {
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(null);
    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.restoreAttempted).toBe(true));
    const readsBefore = fsHandleMocks.listRecentLocalFsHandles.mock.calls.length;

    const gone = [makeRecord(fakeRootHandle('qa-run-a')), makeRecord(fakeRootHandle('qa-run-b'))];
    await act(async () => {
      await result.current.forgetRecent(gone);
    });

    expect(
      fsHandleMocks.forgetRecentLocalFsHandle.mock.calls.map(([record]) => (record as LocalFsHandleRecord).name),
    ).toEqual(['qa-run-a', 'qa-run-b']);
    expect(fsHandleMocks.listRecentLocalFsHandles.mock.calls.length - readsBefore).toBe(1);
    expect(fsHandleMocks.deleteLocalFsHandle).not.toHaveBeenCalled();
  });

  it('still forgets a single folder', async () => {
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(null);
    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.restoreAttempted).toBe(true));

    await act(async () => {
      await result.current.forgetRecent(makeRecord(fakeRootHandle('atlas-old')));
    });

    expect(fsHandleMocks.forgetRecentLocalFsHandle).toHaveBeenCalledTimes(1);
    expect((fsHandleMocks.forgetRecentLocalFsHandle.mock.calls[0]?.[0] as LocalFsHandleRecord).name).toBe('atlas-old');
  });
});

describe('useLocalVaultInternal: restoring the handle on mount', () => {
  it('stays idle and does not build the vault when there is no saved handle', async () => {
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(null);
    const { result } = renderHook(() => useLocalVaultInternal());

    await waitFor(() => expect(result.current.restoreAttempted).toBe(true));

    expect(result.current.status).toBe('idle');
    expect(entitiesMocks.buildLocalManifestWithEntries).not.toHaveBeenCalled();
  });

  it('loads the vault automatically when permission is restored as granted', async () => {
    const root = fakeRootHandle('my-vault');
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    entitiesMocks.buildLocalManifestWithEntries.mockResolvedValue(makeBuildResult());

    const { result } = renderHook(() => useLocalVaultInternal());

    await waitFor(() => expect(result.current.status).toBe('loaded'));
    expect(entitiesMocks.buildLocalManifestWithEntries).toHaveBeenCalledTimes(1);
  });

  it('waits in permission-needed without rebuilding when permission is missing (prompt/denied)', async () => {
    const root = fakeRootHandle('my-vault');
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('prompt');

    const { result } = renderHook(() => useLocalVaultInternal());

    await waitFor(() => expect(result.current.status).toBe('permission-needed'));
    // The core guard: no disk rebuild (which presumes an implicit write) may happen while permission
    // has not been granted.
    expect(entitiesMocks.buildLocalManifestWithEntries).not.toHaveBeenCalled();
  });
});

describe('useLocalVaultInternal: recovery through requestPermission', () => {
  it('returns to normal by loading the vault when re-approval succeeds', async () => {
    const root = fakeRootHandle('my-vault');
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValueOnce('prompt');
    entitiesMocks.buildLocalManifestWithEntries.mockResolvedValue(makeBuildResult());

    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('permission-needed'));

    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    await act(async () => {
      await result.current.requestPermission();
    });

    expect(result.current.status).toBe('loaded');
  });

  it('keeps permission-needed when re-approval is refused and does not proceed quietly', async () => {
    const root = fakeRootHandle('my-vault');
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('prompt');

    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('permission-needed'));

    await act(async () => {
      await result.current.requestPermission();
    });

    expect(result.current.status).toBe('permission-needed');
    expect(entitiesMocks.buildLocalManifestWithEntries).not.toHaveBeenCalled();
  });
});

describe('useLocalVaultInternal: saveDoc conflict contract (regression guard against silent overwrite)', () => {
  async function loadedHookWithDoc(fh: ReturnType<typeof fakeFileHandle>) {
    const root = fakeRootHandle('my-vault');
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    entitiesMocks.buildLocalManifestWithEntries.mockResolvedValue(
      makeBuildResult({
        fileHandles: new Map([['note', fh.handle]]),
      }),
    );
    // After saveDoc succeeds, the follow-up load() takes the incremental path that reuses the
    // previous entries, so that is mocked too.
    entitiesMocks.rebuildLocalManifestIncremental.mockResolvedValue(
      makeBuildResult({
        fingerprint: 'fp-2',
        fileHandles: new Map([['note', fh.handle]]),
      }),
    );

    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));
    return result;
  }

  it('rejects a whole-document saveDoc that changes the existing uid and merged_uids', async () => {
    const uid = '01890f3e-7b5d-4c0a-8f14-123456789abc';
    const mergedUid = '11890f3e-7b5d-4c0a-8f14-123456789abc';
    const raw = `---\nuid: ${uid}\nmerged_uids: [${mergedUid}]\nkind: project\ntitle: A\n---\n\nbody`;
    const fh = fakeFileHandle({ text: raw, lastModified: 1000 });
    const result = await loadedHookWithDoc(fh);

    await expect(
      act(async () => {
        await result.current.saveDoc(
          'note',
          raw.replace(uid, '21890f3e-7b5d-4c0a-8f14-123456789abc'),
        );
      }),
    ).rejects.toThrow(/uid.*immutable|immutable.*uid/i);
    await expect(
      act(async () => {
        await result.current.saveDoc('note', raw.replace(`merged_uids: [${mergedUid}]\n`, ''));
      }),
    ).rejects.toThrow(/merged_uids.*merge/i);

    expect(fh.write).not.toHaveBeenCalled();
    expect(fh.state.text).toBe(raw);
  });

  it('saves normally and rescans when the file holds the text the save was made from', async () => {
    const fh = fakeFileHandle({ text: 'old', lastModified: 1000 });
    const result = await loadedHookWithDoc(fh);

    await act(async () => {
      await result.current.saveDoc('note', 'new content', { expectedText: 'old' });
    });

    expect(fh.write).toHaveBeenCalledWith('new content');
    expect(entitiesMocks.rebuildLocalManifestIncremental).toHaveBeenCalledTimes(1);
  });

  it('throws VaultConflictError, writes no file and does not rescan when the file holds another text', async () => {
    // A real bug once: swallowing this conflict leaves the editor buffer phantom-clean, and the next
    // poll's re-fetch silently overwrites the user's unsaved edits (see the comment in
    // src/views/docs-vault/lib/persistence.ts). At this hook's level, the minimum contract is that
    // **no write happens at all**. The text decides, not the time: an agent's edit inside the
    // clock's grain leaves the time the editor holds (1000) on the file.
    const fh = fakeFileHandle({ text: 'disk content after external edit', lastModified: 1000 });
    const result = await loadedHookWithDoc(fh);

    await expect(
      act(async () => {
        await result.current.saveDoc('note', 'my unsaved edit', { expectedText: 'what the editor opened' });
      }),
    ).rejects.toThrow(VaultConflictError);

    expect(fh.createWritable).not.toHaveBeenCalled();
    expect(fh.write).not.toHaveBeenCalled();
    expect(fh.state.text).toBe('disk content after external edit');
    expect(entitiesMocks.rebuildLocalManifestIncremental).not.toHaveBeenCalled();
    expect(entitiesMocks.buildLocalManifestWithEntries).toHaveBeenCalledTimes(1); // the initial mount load only
  });

  it('refuses a save made from a fresh read when the file moved past the version the person saw', async () => {
    const fh = fakeFileHandle({ text: 'the agent changed the description', lastModified: 2000 });
    const result = await loadedHookWithDoc(fh);

    await expect(
      act(async () => {
        await result.current.saveDoc('note', 'my description', {
          expectedMtime: 1000,
          expectedText: 'the agent changed the description',
        });
      }),
    ).rejects.toThrow(VaultConflictError);
    expect(fh.createWritable).not.toHaveBeenCalled();
  });

  it('reports a write that landed after its own check as the same VaultConflictError', async () => {
    const fh = fakeFileHandle({ text: 'old', lastModified: 1000 });
    fh.close.mockRejectedValueOnce(new ChangedOnDiskError('note.md', 1000, 3000, 'Vault conflict'));
    const result = await loadedHookWithDoc(fh);

    const refusal = await act(async () =>
      result.current.saveDoc('note', 'my edit', { expectedText: 'old' }).then(
        () => null,
        (error: unknown) => error,
      ),
    );

    expect(refusal).toBeInstanceOf(VaultConflictError);
    expect(refusal).toMatchObject({ slug: 'note', expectedMtime: 1000, currentMtime: 3000 });
    expect(entitiesMocks.rebuildLocalManifestIncremental).not.toHaveBeenCalled();
  });

  it('throws and writes nothing when saving a slug that has no handle', async () => {
    const fh = fakeFileHandle({ text: 'x', lastModified: 1000 });
    const result = await loadedHookWithDoc(fh);

    await expect(
      act(async () => {
        await result.current.saveDoc('does-not-exist', 'y', {});
      }),
    ).rejects.toThrow(/no file handle/);

    expect(fh.write).not.toHaveBeenCalled();
  });

  it('refuses to save over a document that is not UTF-8, so its bytes stay', async () => {
    const fh = fakeFileHandle({ text: '', bytes: NOT_UTF8, lastModified: 1000 });
    const result = await loadedHookWithDoc(fh);

    await expect(
      act(async () => {
        await result.current.saveDoc('note', '# replaced\n');
      }),
    ).rejects.toMatchObject({ code: 'not-utf8' });

    expect(fh.createWritable).not.toHaveBeenCalled();
    expect(fh.state.bytes).toBe(NOT_UTF8);
  });
});

describe('useLocalVaultInternal: updateFrontmatter conflict contract', () => {
  it('lets a legacy document without a UID initialize its UID once together with a kind promotion', async () => {
    const uid = '01890f3e-7b5d-4c0a-8f14-123456789abc';
    const fh = fakeFileHandle({ text: '# Legacy document\n', lastModified: 1000 });
    const root = fakeRootHandle('my-vault');
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    entitiesMocks.buildLocalManifestWithEntries.mockResolvedValue(
      makeBuildResult({ fileHandles: new Map([['legacy', fh.handle]]) }),
    );

    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));

    await act(async () => {
      await result.current.updateFrontmatter('legacy', {
        uid,
        kind: 'element',
        title: 'Legacy',
      }, { skipRefresh: true });
    });

    expect(fh.state.text).toContain(`uid: ${uid}`);
    expect(fh.state.text).toContain('kind: element');
  });

  it('cannot change an already issued uid and merge history with a generic frontmatter patch', async () => {
    const uid = '01890f3e-7b5d-4c0a-8f14-123456789abc';
    const fh = fakeFileHandle({
      text: `---\nuid: ${uid}\nkind: project\ntitle: A\n---\n\nbody`,
      lastModified: 1000,
    });
    const root = fakeRootHandle('my-vault');
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    entitiesMocks.buildLocalManifestWithEntries.mockResolvedValue(
      makeBuildResult({
        manifest: manifestWithDoc('note', { uid, kind: 'project', title: 'A' }),
        fileHandles: new Map([['note', fh.handle]]),
      }),
    );

    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));

    await expect(
      act(async () => {
        await result.current.updateFrontmatter('note', {
          uid: '11890f3e-7b5d-4c0a-8f14-123456789abc',
        });
      }),
    ).rejects.toThrow(/uid.*immutable|immutable.*uid/i);
    await expect(
      act(async () => {
        await result.current.updateFrontmatter('note', {
          merged_uids: ['11890f3e-7b5d-4c0a-8f14-123456789abc'],
        });
      }),
    ).rejects.toThrow(/merged_uids.*merge/i);

    expect(fh.write).not.toHaveBeenCalled();
    expect(fh.state.text).toContain(`uid: ${uid}`);
  });

  it('throws VaultConflictError and writes no file on an expectedMtime conflict', async () => {
    const fh = fakeFileHandle({
      text: '---\ntitle: A\n---\n\nbody',
      lastModified: 5000,
    });
    const root = fakeRootHandle('my-vault');
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    entitiesMocks.buildLocalManifestWithEntries.mockResolvedValue(
      makeBuildResult({ fileHandles: new Map([['note', fh.handle]]) }),
    );

    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));

    await expect(
      act(async () => {
        await result.current.updateFrontmatter(
          'note',
          { title: 'B' },
          { expectedMtime: 4000 },
        );
      }),
    ).rejects.toThrow(VaultConflictError);

    expect(fh.createWritable).not.toHaveBeenCalled();
    expect(fh.state.text).toBe('---\ntitle: A\n---\n\nbody');
  });

  it('refuses a frontmatter edit of a document that is not UTF-8, so its bytes stay', async () => {
    const fh = fakeFileHandle({ text: '', bytes: NOT_UTF8, lastModified: 1000 });
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(fakeRootHandle('my-vault')));
    entitiesMocks.buildLocalManifestWithEntries.mockResolvedValue(
      makeBuildResult({ fileHandles: new Map([['note', fh.handle]]) }),
    );
    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));

    await expect(
      act(async () => {
        await result.current.updateFrontmatter('note', { relates: ['capabilities/x'] });
      }),
    ).rejects.toMatchObject({ code: 'not-utf8' });

    expect(fh.createWritable).not.toHaveBeenCalled();
    expect(fh.state.bytes).toBe(NOT_UTF8);
  });
});

describe('useLocalVaultInternal: refresh() and poll merging', () => {
  it('skips the full rebuild when the fingerprint is unchanged (no change, only a free comparison)', async () => {
    const root = fakeRootHandle('my-vault');
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    entitiesMocks.buildLocalManifestWithEntries.mockResolvedValue(
      makeBuildResult({ fingerprint: 'fp-same' }),
    );
    entitiesMocks.computeLocalVaultFingerprint.mockResolvedValue('fp-same');

    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));
    expect(entitiesMocks.buildLocalManifestWithEntries).toHaveBeenCalledTimes(1);

    await act(async () => {
      await result.current.refresh();
    });

    // Only the fingerprint is compared — no rebuild (load) call.
    expect(entitiesMocks.buildLocalManifestWithEntries).toHaveBeenCalledTimes(1);
    expect(entitiesMocks.rebuildLocalManifestIncremental).not.toHaveBeenCalled();
  });

  it('has refresh run a full rebuild (load) and merge disk changes when the fingerprint changes', async () => {
    const root = fakeRootHandle('my-vault');
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    entitiesMocks.buildLocalManifestWithEntries.mockResolvedValue(
      makeBuildResult({ fingerprint: 'fp-1' }),
    );
    entitiesMocks.rebuildLocalManifestIncremental.mockResolvedValue(
      makeBuildResult({ fingerprint: 'fp-2' }),
    );
    entitiesMocks.computeLocalVaultFingerprint.mockResolvedValue('fp-2');

    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));

    await act(async () => {
      await result.current.refresh();
    });

    expect(entitiesMocks.rebuildLocalManifestIncremental).toHaveBeenCalledTimes(1);
  });

  it('falls back safely to a full rebuild when the fingerprint calculation fails', async () => {
    const root = fakeRootHandle('my-vault');
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    entitiesMocks.buildLocalManifestWithEntries.mockResolvedValue(makeBuildResult());
    entitiesMocks.rebuildLocalManifestIncremental.mockResolvedValue(makeBuildResult());
    entitiesMocks.computeLocalVaultFingerprint.mockRejectedValue(new Error('fs error'));

    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));

    await act(async () => {
      await result.current.refresh();
    });

    expect(entitiesMocks.rebuildLocalManifestIncremental).toHaveBeenCalledTimes(1);
  });
});

describe('useLocalVaultInternal: auto-refresh on returning to the tab (poll to merge path)', () => {
  it('reloads automatically when a fingerprint change is detected on focus return', async () => {
    const root = fakeRootHandle('my-vault');
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    entitiesMocks.buildLocalManifestWithEntries.mockResolvedValue(
      makeBuildResult({ fingerprint: 'fp-1' }),
    );
    entitiesMocks.rebuildLocalManifestIncremental.mockResolvedValue(
      makeBuildResult({ fingerprint: 'fp-2' }),
    );
    entitiesMocks.computeLocalVaultFingerprint.mockResolvedValue('fp-2');

    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));
    expect(entitiesMocks.buildLocalManifestWithEntries).toHaveBeenCalledTimes(1);

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      // The fingerprint comparison and the conditional load() inside fire() are all microtask and
      // promise chains, so they are flushed.
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    await waitFor(() =>
      expect(entitiesMocks.rebuildLocalManifestIncremental).toHaveBeenCalledTimes(1),
    );
  });
});

describe('useLocalVaultInternal: protecting existing files (createDoc / renameDoc)', () => {
  it('createDoc: does not write a kind node to disk without a valid uid', async () => {
    const created = fakeFileHandle({ text: '', lastModified: 0 });
    const getFileHandle = vi.fn(async (_name: string, options?: { create?: boolean }) => {
      if (options?.create) return created.handle;
      throw new DOMException('missing', 'NotFoundError');
    });
    const root = {
      kind: 'directory',
      name: 'my-vault',
      getFileHandle,
    } as unknown as FileSystemDirectoryHandle;
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    entitiesMocks.buildLocalManifestWithEntries.mockResolvedValue(makeBuildResult());

    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));

    await expect(
      act(async () => {
        await result.current.createDoc('new', '---\nkind: project\ntitle: Missing UID\n---\n');
      }),
    ).rejects.toThrow(/uid/i);

    expect(created.write).not.toHaveBeenCalled();
  });

  it('createDoc: does not write a new node that collides with an existing primary or merged UID', async () => {
    const uid = '01890f3e-7b5d-4c0a-8f14-123456789abc';
    const mergedUid = '11890f3e-7b5d-4c0a-8f14-123456789abc';
    const created = fakeFileHandle({ text: '', lastModified: 0 });
    const getFileHandle = vi.fn(async (_name: string, options?: { create?: boolean }) => {
      if (options?.create) return created.handle;
      throw new DOMException('missing', 'NotFoundError');
    });
    const root = {
      kind: 'directory',
      name: 'my-vault',
      getFileHandle,
    } as unknown as FileSystemDirectoryHandle;
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    entitiesMocks.buildLocalManifestWithEntries.mockResolvedValue(
      makeBuildResult({
        manifest: manifestWithDoc('existing', {
          uid,
          merged_uids: [mergedUid],
          kind: 'project',
          title: 'Existing',
        }),
      }),
    );

    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));

    await expect(
      act(async () => {
        await result.current.createDoc(
          'new',
          `---\nuid: ${uid}\nkind: project\ntitle: Duplicate\n---\n`,
        );
      }),
    ).rejects.toThrow(/UID collision.*existing/i);

    await expect(
      act(async () => {
        await result.current.createDoc(
          'new-from-absorbed-id',
          `---\nuid: 21890f3e-7b5d-4c0a-8f14-123456789abc\nmerged_uids: [${mergedUid}]\nkind: project\ntitle: Duplicate absorbed identity\n---\n`,
        );
      }),
    ).rejects.toThrow(/UID collision.*existing/i);

    expect(created.write).not.toHaveBeenCalled();
  });

  it('createDoc: rechecks the same slug that appeared externally after load and does not overwrite it', async () => {
    const external = fakeFileHandle({
      text: '---\nuid: 01890f3e-7b5d-4c0a-8f14-123456789abc\nkind: project\ntitle: External\n---\n',
      lastModified: 2000,
    });
    const getFileHandle = vi.fn(async (name: string) => {
      if (name === 'new.md') return external.handle;
      throw new DOMException('missing', 'NotFoundError');
    });
    const root = {
      kind: 'directory',
      name: 'my-vault',
      getFileHandle,
    } as unknown as FileSystemDirectoryHandle;
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    entitiesMocks.buildLocalManifestWithEntries.mockResolvedValue(makeBuildResult());

    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));

    await expect(
      act(async () => {
        await result.current.createDoc(
          'new',
          '---\nuid: 11890f3e-7b5d-4c0a-8f14-123456789abc\nkind: project\ntitle: New\n---\n',
        );
      }),
    ).rejects.toThrow(/already exists/);

    expect(external.write).not.toHaveBeenCalled();
    expect(external.state.text).toContain('title: External');
  });

  it('createDoc: throws and does not overwrite the existing file when the slug already exists', async () => {
    const fh = fakeFileHandle({ text: 'existing', lastModified: 1000 });
    const root = fakeRootHandle('my-vault');
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    entitiesMocks.buildLocalManifestWithEntries.mockResolvedValue(
      makeBuildResult({ fileHandles: new Map([['note', fh.handle]]) }),
    );

    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));

    await expect(
      act(async () => {
        await result.current.createDoc('note', 'new doc content');
      }),
    ).rejects.toThrow(/already exists/);

    expect(fh.write).not.toHaveBeenCalled();
    expect(fh.state.text).toBe('existing');
  });

  it('renameDoc: throws and does not overwrite when the new slug already exists', async () => {
    const target = fakeFileHandle({ text: 'target content', lastModified: 1000 });
    const source = fakeFileHandle({ text: 'source content', lastModified: 1000 });
    const root = fakeRootHandle('my-vault');
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    entitiesMocks.buildLocalManifestWithEntries.mockResolvedValue(
      makeBuildResult({
        fileHandles: new Map([
          ['a', source.handle],
          ['b', target.handle],
        ]),
      }),
    );

    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));

    await expect(
      act(async () => {
        await result.current.renameDoc('a', 'b');
      }),
    ).rejects.toThrow(/already exists/);

    expect(target.write).not.toHaveBeenCalled();
    expect(target.state.text).toBe('target content');
  });

  it('renameDoc: the moved file declares its new address when its slug mirrored the old one', async () => {
    const source = fakeFileHandle({
      text:
        '---\nuid: 292f0e3a-23a8-4bad-9f87-7a38e1f1a01c\nslug: capabilities/a\nkind: capability\n' +
        'title: A\n---\n\nBody stays.\n',
      lastModified: 1000,
    });
    const created = fakeFileHandle({ text: '', lastModified: 0 });
    const removeEntry = vi.fn(async () => {});
    const capabilities = {
      kind: 'directory',
      name: 'capabilities',
      getFileHandle: vi.fn(async () => created.handle),
      removeEntry,
    };
    const root = {
      kind: 'directory',
      name: 'my-vault',
      getDirectoryHandle: vi.fn(async () => capabilities),
    } as unknown as FileSystemDirectoryHandle;
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    entitiesMocks.buildLocalManifestWithEntries.mockResolvedValue(
      makeBuildResult({ fileHandles: new Map([['capabilities/a', source.handle]]) }),
    );
    entitiesMocks.rebuildLocalManifestIncremental.mockResolvedValue(makeBuildResult());

    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));

    await act(async () => {
      await result.current.renameDoc('capabilities/a', 'capabilities/b', { expectedMtime: 1000 });
    });

    expect(created.state.text).toContain('slug: capabilities/b\n');
    expect(created.state.text).not.toContain('capabilities/a');
    expect(created.state.text).toContain('Body stays.');
    expect(removeEntry).toHaveBeenCalledWith('a.md');
  });

  function reclassifyFixture(referrerText: string, referrerBytes?: Uint8Array<ArrayBuffer>) {
    const source = fakeFileHandle({
      text:
        '---\nuid: 292f0e3a-23a8-4bad-9f87-7a38e1f1a01c\nslug: capabilities/companion-memories\n' +
        'kind: capability\ntitle: Companion memories\n---\n\nBody.\n',
      lastModified: 1000,
    });
    const referrer = fakeFileHandle({ text: referrerText, bytes: referrerBytes, lastModified: 1000 });
    const created = fakeFileHandle({ text: '', lastModified: 0 });
    const removeEntry = vi.fn(async () => {});
    const elements = { kind: 'directory', name: 'elements', getFileHandle: vi.fn(async () => created.handle) };
    const capabilities = { kind: 'directory', name: 'capabilities', removeEntry };
    const root = {
      kind: 'directory',
      name: 'my-vault',
      getDirectoryHandle: vi.fn(async (name: string) => (name === 'elements' ? elements : capabilities)),
    } as unknown as FileSystemDirectoryHandle;
    const manifest = manifestWithDoc('capabilities/companion-memories', { kind: 'capability' });
    manifest.docs.push({
      ...manifest.docs[0],
      slug: 'domains/human-workbench',
      path: 'domains/human-workbench.md',
      frontmatter: { kind: 'domain' },
    });
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    // Set here, not only by the file's afterEach, so the test also runs alone (`-t`).
    fsHandleMocks.listRecentLocalFsHandles.mockResolvedValue([]);
    entitiesMocks.buildLocalManifestWithEntries.mockResolvedValue(
      makeBuildResult({
        manifest,
        fileHandles: new Map([
          ['capabilities/companion-memories', source.handle],
          ['domains/human-workbench', referrer.handle],
        ]),
      }),
    );
    entitiesMocks.rebuildLocalManifestIncremental.mockResolvedValue(makeBuildResult());
    return { source, referrer, created, removeEntry };
  }

  const WORKBENCH =
    '---\nkind: domain\ntitle: Human workbench\n' +
    'capabilities: [capabilities/agent-work-visibility, capabilities/companion-memories]\n' +
    'elements: [elements/map-camera]\n---\n\nBody.\n';

  it('renameDoc: a kind change moves the referrer entry into the list for the new kind, and says so', async () => {
    const { referrer, created } = reclassifyFixture(WORKBENCH);
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));

    let report: Awaited<ReturnType<typeof result.current.renameDoc>> | undefined;
    await act(async () => {
      report = await result.current.renameDoc('capabilities/companion-memories', 'elements/companion-memories', {
        rewriteBacklinks: true,
        expectedMtime: 1000,
        frontmatterUpdates: { kind: 'element' },
      });
    });

    expect(created.state.text).toContain('kind: element\n');
    expect(referrer.state.text).toContain('capabilities: [capabilities/agent-work-visibility]\n');
    expect(referrer.state.text).toContain('elements: [elements/map-camera, elements/companion-memories]\n');
    expect(report?.referrers).toEqual([
      {
        slug: 'domains/human-workbench',
        moved: [{ ref: 'elements/companion-memories', from: 'capabilities', to: 'elements' }],
        kept: [],
        failed: false,
      },
    ]);
  });

  it('renameDoc: a referrer it may not write is reported, not silently skipped', async () => {
    const { referrer } = reclassifyFixture(WORKBENCH);
    fsHandleMocks.verifyHandlePermission.mockImplementation(async (handle: unknown, mode: string) =>
      handle === referrer.handle && mode === 'readwrite' ? 'denied' : 'granted',
    );
    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));

    let report: Awaited<ReturnType<typeof result.current.renameDoc>> | undefined;
    await act(async () => {
      report = await result.current.renameDoc('capabilities/companion-memories', 'elements/companion-memories', {
        rewriteBacklinks: true,
        frontmatterUpdates: { kind: 'element' },
      });
    });

    expect(referrer.write).not.toHaveBeenCalled();
    expect(referrer.state.text).toBe(WORKBENCH);
    expect(report?.referrers).toEqual([
      { slug: 'domains/human-workbench', moved: [], kept: [], failed: true },
    ]);
  });

  it('renameDoc: a referrer that is not UTF-8 keeps its bytes and is reported, not rewritten', async () => {
    const body = WORKBENCH.slice(0, WORKBENCH.indexOf('Body.'));
    const bytes = Uint8Array.from([...new TextEncoder().encode(body), 0xb0, 0xe1, 0x0a]);
    const { referrer } = reclassifyFixture('', bytes);
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));

    let report: Awaited<ReturnType<typeof result.current.renameDoc>> | undefined;
    await act(async () => {
      report = await result.current.renameDoc('capabilities/companion-memories', 'elements/companion-memories', {
        rewriteBacklinks: true,
        frontmatterUpdates: { kind: 'element' },
      });
    });

    expect(referrer.createWritable).not.toHaveBeenCalled();
    expect(referrer.state.bytes).toBe(bytes);
    expect(report?.referrers).toEqual([
      { slug: 'domains/human-workbench', moved: [], kept: [], failed: true },
    ]);
  });

  it('renameDoc: refuses to move a document that is not UTF-8, so nothing is written or removed', async () => {
    const source = fakeFileHandle({ text: '', bytes: NOT_UTF8, lastModified: 1000 });
    const created = fakeFileHandle({ text: '', lastModified: 0 });
    const removeEntry = vi.fn(async () => {});
    const capabilities = { kind: 'directory', name: 'capabilities', getFileHandle: vi.fn(async () => created.handle), removeEntry };
    const root = {
      kind: 'directory',
      name: 'my-vault',
      getDirectoryHandle: vi.fn(async () => capabilities),
    } as unknown as FileSystemDirectoryHandle;
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    entitiesMocks.buildLocalManifestWithEntries.mockResolvedValue(
      makeBuildResult({ fileHandles: new Map([['capabilities/a', source.handle]]) }),
    );
    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));

    await expect(
      act(async () => {
        await result.current.renameDoc('capabilities/a', 'capabilities/b');
      }),
    ).rejects.toMatchObject({ code: 'not-utf8' });

    expect(created.createWritable).not.toHaveBeenCalled();
    expect(removeEntry).not.toHaveBeenCalled();
    expect(source.state.bytes).toBe(NOT_UTF8);
  });

  it('reclassifyDoc: a kind change in place moves referrer entries too', async () => {
    const doc = fakeFileHandle({
      text: '---\nuid: 292f0e3a-23a8-4bad-9f87-7a38e1f1a01c\nkind: capability\ntitle: X\n---\n',
      lastModified: 1000,
    });
    const referrer = fakeFileHandle({
      text: '---\nkind: domain\ncapabilities: [notes/x, capabilities/y]\n---\n',
      lastModified: 1000,
    });
    const manifest = manifestWithDoc('notes/x', { kind: 'capability' });
    manifest.docs.push({ ...manifest.docs[0], slug: 'domains/d', path: 'domains/d.md', frontmatter: { kind: 'domain' } });
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(fakeRootHandle('my-vault')));
    fsHandleMocks.listRecentLocalFsHandles.mockResolvedValue([]);
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    const build = makeBuildResult({
      manifest,
      fileHandles: new Map([
        ['notes/x', doc.handle],
        ['domains/d', referrer.handle],
      ]),
    });
    entitiesMocks.buildLocalManifestWithEntries.mockResolvedValue(build);
    entitiesMocks.rebuildLocalManifestIncremental.mockResolvedValue(build);
    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));

    // A patch that keeps the kind touches only its own file, through either door.
    await act(async () => {
      await result.current.reclassifyDoc('notes/x', { title: 'X2' });
    });
    expect(referrer.write).not.toHaveBeenCalled();

    let report: Awaited<ReturnType<typeof result.current.reclassifyDoc>> | undefined;
    await act(async () => {
      report = await result.current.reclassifyDoc('notes/x', { kind: 'element' });
    });
    expect(doc.state.text).toContain('kind: element\n');
    expect(referrer.state.text).toBe('---\nkind: domain\ncapabilities: [capabilities/y]\nelements: [notes/x]\n---\n\n');
    expect(report?.referrers).toEqual([
      {
        slug: 'domains/d',
        moved: [{ ref: 'notes/x', from: 'capabilities', to: 'elements' }],
        kept: [],
        failed: false,
      },
    ]);
  });

  it('renameDoc: an outside change since the move was offered is refused, and nothing moves', async () => {
    const source = fakeFileHandle({
      text: '---\nslug: capabilities/a\nkind: capability\ntitle: A\n---\n',
      lastModified: 2000,
    });
    const getDirectoryHandle = vi.fn();
    const root = { kind: 'directory', name: 'my-vault', getDirectoryHandle } as unknown as FileSystemDirectoryHandle;
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    entitiesMocks.buildLocalManifestWithEntries.mockResolvedValue(
      makeBuildResult({ fileHandles: new Map([['capabilities/a', source.handle]]) }),
    );

    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));

    await expect(
      act(async () => {
        await result.current.renameDoc('capabilities/a', 'capabilities/b', { expectedMtime: 1000 });
      }),
    ).rejects.toThrow(VaultConflictError);
    // The sidecar readers look up `.codex` and friends on load; the move never reached its folder.
    expect(getDirectoryHandle).not.toHaveBeenCalledWith('capabilities', expect.anything());
    expect(source.write).not.toHaveBeenCalled();
  });

  it('a refused save records the outside change it reported, and only that change', async () => {
    const fh = fakeFileHandle({ text: 'disk content after external edit', lastModified: 2000 });
    const root = fakeRootHandle('my-vault');
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    entitiesMocks.buildLocalManifestWithEntries.mockResolvedValue(
      makeBuildResult({ fileHandles: new Map([['note', fh.handle]]) }),
    );

    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));

    await expect(
      act(async () => {
        await result.current.updateFrontmatter('note', { title: 'Mine' }, { expectedMtime: 1000 });
      }),
    ).rejects.toThrow(VaultConflictError);

    // A later outside edit (a newer time) is still owed its notice, and clears the record.
    expect(result.current.consumeReportedConflicts(new Map([['note', 3000]]))).toEqual(new Set());
    expect(result.current.consumeReportedConflicts(new Map([['note', 2000]]))).toEqual(new Set());

    await expect(
      act(async () => {
        await result.current.saveDoc('note', 'mine', { expectedText: 'what I opened' });
      }),
    ).rejects.toThrow(VaultConflictError);
    expect(result.current.consumeReportedConflicts(new Map([['other', 2000]]))).toEqual(new Set());
    expect(result.current.consumeReportedConflicts(new Map([['note', 2000]]))).toEqual(
      new Set(['note']),
    );
    // Reported once: the record is gone after that observation.
    expect(result.current.consumeReportedConflicts(new Map([['note', 2000]]))).toEqual(new Set());
  });

  it('consumes a self-write reservation only on an observed slug and can roll it back on failure', async () => {
    const root = fakeRootHandle('my-vault');
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    entitiesMocks.buildLocalManifestWithEntries.mockResolvedValue(makeBuildResult());

    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));

    act(() => result.current.markSelfWrite('wiki/native-create'));
    expect(result.current.consumeSelfWrittenSlugs(new Set())).toEqual(new Set());
    expect(result.current.consumeSelfWrittenSlugs(new Set(['wiki/other']))).toEqual(new Set());
    expect(result.current.consumeSelfWrittenSlugs(new Set(['wiki/native-create']))).toEqual(
      new Set(['wiki/native-create']),
    );
    expect(result.current.consumeSelfWrittenSlugs(new Set(['wiki/native-create']))).toEqual(
      new Set(),
    );

    act(() => result.current.markSelfWrite('wiki/failed-create'));
    act(() => result.current.unmarkSelfWrite('wiki/failed-create'));
    expect(result.current.consumeSelfWrittenSlugs(new Set(['wiki/failed-create']))).toEqual(
      new Set(),
    );
    expect(result.current.selfEditTimestamps.has('wiki/failed-create')).toBe(false);
  });
});

describe('structurallyEqualStatus: the polling guard actually works', () => {
  it('judges nested status with identical content as equal even when rebuilt on every parse', async () => {
    const { structurallyEqualStatus } = await import('./vault-sidecars');
    const { emptyAgentActivityStatus } = await import('../agent-activity-status');
    expect(
      structurallyEqualStatus(emptyAgentActivityStatus(), emptyAgentActivityStatus()),
    ).toBe(true);
  });

  it('judges it different when a single nested field differs', async () => {
    const { structurallyEqualStatus } = await import('./vault-sidecars');
    const { emptyAgentActivityStatus } = await import('../agent-activity-status');
    const changed = emptyAgentActivityStatus();
    changed.proof.sources.mcp = 1;
    expect(structurallyEqualStatus(emptyAgentActivityStatus(), changed)).toBe(false);
  });

  /* Age fields embed `Date.now()` at parse time, so they stay out of the compare; `stale` stays in. */
  it('judges two heartbeat statuses differing only in ageMs as equal', async () => {
    const { comparableAgentActivityStatus, structurallyEqualStatus } = await import('./vault-sidecars');
    const { emptyAgentActivityStatus } = await import('../agent-activity-status');
    const a = { ...emptyAgentActivityStatus(), ageMs: 1_000 };
    const b = { ...emptyAgentActivityStatus(), ageMs: 4_500 };
    b.refreshRequest = { ...b.refreshRequest, previousAgeMs: 4_500 };
    expect(
      structurallyEqualStatus(comparableAgentActivityStatus(a), comparableAgentActivityStatus(b)),
    ).toBe(true);
  });

  it('judges two reads of the same map analysis lines as equal, and a new line as a change', async () => {
    const { comparableMapAnalysisRecord, structurallyEqualStatus } = await import('./vault-sidecars');
    const analysis = (added: number) => ({
      id: 'a1',
      number: 1,
      origin: 'session' as const,
      startedAt: '2026-11-24T08:00:00.000Z',
      at: '2026-11-24T08:00:00.000Z',
      agent: null,
      sourceCommit: null,
      sourceDirty: null,
      abilities: null,
      share: null,
      areas: null,
      concepts: { added, changed: 0, removed: 0 },
      sessions: 1,
    });
    const now = Date.parse('2026-11-24T09:00:00.000Z');
    const read = (added: number, readAtMs: number) => ({ kind: 'read' as const, analyses: [analysis(added)], readAtMs });
    const first = read(1, now);
    const again = read(1, now + 5_000);
    const moved = read(2, now + 5_000);
    expect(structurallyEqualStatus(comparableMapAnalysisRecord(first), comparableMapAnalysisRecord(again))).toBe(true);
    expect(structurallyEqualStatus(comparableMapAnalysisRecord(first), comparableMapAnalysisRecord(moved))).toBe(false);
  });

  it('treats a stale transition as a change still', async () => {
    const { comparableAgentActivityStatus, structurallyEqualStatus } = await import('./vault-sidecars');
    const { emptyAgentActivityStatus } = await import('../agent-activity-status');
    const fresh = { ...emptyAgentActivityStatus(), ageMs: 1_000, stale: false };
    const stale = { ...emptyAgentActivityStatus(), ageMs: 999_000, stale: true };
    expect(
      structurallyEqualStatus(
        comparableAgentActivityStatus(fresh),
        comparableAgentActivityStatus(stale),
      ),
    ).toBe(false);
  });
});
