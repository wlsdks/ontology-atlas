import { act, renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VaultManifest } from '@/entities/docs-vault';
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
 *  E. refresh() — a stamp check against the folder Rust holds (unchanged stamps keep the open)
 *  F. auto-refresh on tab focus — the path where a poll detects and merges a disk change
 *  G. createDoc / renameDoc — the guard against silently overwriting an existing file
 */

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
  getTauriVaultRootPath: vi.fn(() => '/Users/dana/my-vault'),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/vault-folder/native-vault/tauri-vault-files')>()),
  tauriVaultPathExists: vi.fn(async () => true),
  listTauriDirectoryNames: vi.fn(async () => []),
  readTauriVaultTextTail: vi.fn(async () => ''),
}));
vi.mock('@/entities/vault-session/model/held-folder/held-open', async (importOriginal) =>
  (await import('@/tests/helpers/fake-held-open')).fakedHeldOpenModule(importOriginal));
vi.mock('@/entities/vault-session/model/held-folder/folder-stamps', async (importOriginal) =>
  (await import('@/tests/helpers/fake-held-open')).fakedFolderStampsModule(importOriginal));

import { heldOpens, type FakeFolderRead } from '@/tests/helpers/fake-held-open';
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

function manifestWithDoc(slug: string, frontmatter: Record<string, unknown>): VaultManifest {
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

function makeBuildResult(overrides: Partial<FakeFolderRead> = {}): FakeFolderRead {
  return {
    manifest: emptyManifest() as VaultManifest,
    fileHandles: new Map<string, FileSystemFileHandle>(),
    imageHandles: new Map<string, FileSystemFileHandle>(),
    ...overrides,
  };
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
  heldOpens.reset();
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
    expect(heldOpens.read).not.toHaveBeenCalled();
  });

  it('loads the vault automatically when permission is restored as granted', async () => {
    const root = fakeRootHandle('my-vault');
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    heldOpens.read.mockResolvedValue(makeBuildResult());

    const { result } = renderHook(() => useLocalVaultInternal());

    await waitFor(() => expect(result.current.status).toBe('loaded'));
    expect(heldOpens.read).toHaveBeenCalledTimes(1);
  });

  it('waits in permission-needed without rebuilding when permission is missing (prompt/denied)', async () => {
    const root = fakeRootHandle('my-vault');
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('prompt');

    const { result } = renderHook(() => useLocalVaultInternal());

    await waitFor(() => expect(result.current.status).toBe('permission-needed'));
    // The core guard: no disk rebuild (which presumes an implicit write) may happen while permission
    // has not been granted.
    expect(heldOpens.read).not.toHaveBeenCalled();
  });
});

describe('useLocalVaultInternal: recovery through requestPermission', () => {
  it('returns to normal by loading the vault when re-approval succeeds', async () => {
    const root = fakeRootHandle('my-vault');
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValueOnce('prompt');
    heldOpens.read.mockResolvedValue(makeBuildResult());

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
    expect(heldOpens.read).not.toHaveBeenCalled();
  });
});

describe('useLocalVaultInternal: saveDoc conflict contract (regression guard against silent overwrite)', () => {
  async function loadedHookWithDoc(fh: ReturnType<typeof fakeFileHandle>) {
    const root = fakeRootHandle('my-vault');
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    heldOpens.read.mockResolvedValue(
      makeBuildResult({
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
    // The open itself and the wait for Rust's revision of the save.
    expect(heldOpens.read).toHaveBeenCalledTimes(2);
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
    expect(heldOpens.read).toHaveBeenCalledTimes(1); // the initial mount load only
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
    expect(heldOpens.read).toHaveBeenCalledTimes(1);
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

describe('useLocalVaultInternal: refresh() against the folder Rust holds', () => {
  async function loadedHook() {
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(fakeRootHandle('my-vault')));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    heldOpens.read.mockResolvedValue(makeBuildResult());
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.status).toBe('loaded'));
    return hook.result;
  }

  it('keeps the open while the folder\'s stamps are unchanged, comparing only them', async () => {
    const result = await loadedHook();

    await act(async () => {
      await result.current.refresh();
      await result.current.refresh();
    });

    expect(heldOpens.digest).toHaveBeenCalledTimes(2);
    expect(heldOpens.opens).toHaveLength(1);
    expect(heldOpens.read).toHaveBeenCalledTimes(1);
  });

  it('opens the folder again when its stamps changed and Rust told no revision', async () => {
    const result = await loadedHook();
    await act(async () => {
      await result.current.refresh();
    });
    heldOpens.digest.mockResolvedValue('stamps-2');

    await act(async () => {
      await result.current.refresh();
    });

    await waitFor(() => expect(heldOpens.opens).toHaveLength(2));
    await waitFor(() => expect(result.current.status).toBe('loaded'));
  });

  it('keeps the open when the stamps cannot be read', async () => {
    const result = await loadedHook();
    heldOpens.digest.mockRejectedValue(new Error('fs error'));

    await act(async () => {
      await result.current.refresh();
      await result.current.refresh();
    });

    expect(heldOpens.opens).toHaveLength(1);
    expect(result.current.status).toBe('loaded');
  });
});

describe('useLocalVaultInternal: checking on returning to the tab', () => {
  it('compares the folder\'s stamps when the window regains focus', async () => {
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(fakeRootHandle('my-vault')));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    heldOpens.read.mockResolvedValue(makeBuildResult());
    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });

    await waitFor(() => expect(heldOpens.digest).toHaveBeenCalledTimes(1));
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
    heldOpens.read.mockResolvedValue(makeBuildResult());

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
    heldOpens.read.mockResolvedValue(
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
    heldOpens.read.mockResolvedValue(makeBuildResult());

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
    heldOpens.read.mockResolvedValue(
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
    heldOpens.read.mockResolvedValue(
      makeBuildResult({
        manifest,
        fileHandles: new Map([
          ['capabilities/companion-memories', source.handle],
          ['domains/human-workbench', referrer.handle],
        ]),
      }),
    );
    return { source, referrer, created, removeEntry };
  }

  const WORKBENCH =
    '---\nkind: domain\ntitle: Human workbench\n' +
    'capabilities: [capabilities/agent-work-visibility, capabilities/companion-memories]\n' +
    'elements: [elements/map-camera]\n---\n\nBody.\n';

  it('a refused save records the outside change it reported, and only that change', async () => {
    const fh = fakeFileHandle({ text: 'disk content after external edit', lastModified: 2000 });
    const root = fakeRootHandle('my-vault');
    fsHandleMocks.getLocalFsHandle.mockResolvedValue(makeRecord(root));
    fsHandleMocks.verifyHandlePermission.mockResolvedValue('granted');
    heldOpens.read.mockResolvedValue(
      makeBuildResult({ fileHandles: new Map([['note', fh.handle]]) }),
    );

    const { result } = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(result.current.status).toBe('loaded'));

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
    heldOpens.read.mockResolvedValue(makeBuildResult());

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
