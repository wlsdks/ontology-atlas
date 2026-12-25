import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const memory = new Map<string, unknown>();
const tauriApiMock = vi.hoisted(() => ({
  runtimeAvailable: false,
  invoke: vi.fn(),
}));

vi.mock('@/shared/lib/vault-folder/idb-kv', () => ({
  idbGet: vi.fn(async (key: string) => memory.get(key)),
  idbSet: vi.fn(async (key: string, value: unknown) => {
    memory.set(key, value);
  }),
  idbDel: vi.fn(async (key: string) => {
    memory.delete(key);
  }),
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: tauriApiMock.invoke,
  isTauri: () => tauriApiMock.runtimeAvailable,
}));

import {
  CURRENT_LOCAL_FS_HANDLE_ID,
  deleteLocalFsHandle,
  forgetRecentLocalFsHandle,
  getLocalFsHandle,
  listRecentLocalFsHandles,
  putLocalFsHandle,
  recordListedLocalFsHandleContents,
  recordLocalFsHandleContents,
  touchLocalFsHandle,
} from './store';
import type { LocalFsHandleRecord } from '../model/local-fs-handle-record';
import { idbGet, idbSet } from '@/shared/lib/vault-folder/idb-kv';
import type { VaultMapSummary } from '@/shared/lib/open-vault/tree-facts-protocol';

/** Written out, not asked of Rust: the store keeps a record as it is, and the Windows lane runs this file without that program. */
const SUMMARY: VaultMapSummary = { format: 2, counts: { project: 1, domain: 0, capability: 0, element: 0 }, nodes: 'AA==', edges: '', tree: 0, labels: [], held: [] };

function fakeHandle(name: string): FileSystemDirectoryHandle {
  return { kind: 'directory', name } as unknown as FileSystemDirectoryHandle;
}

beforeEach(() => {
  memory.clear();
  tauriApiMock.runtimeAvailable = false;
  tauriApiMock.invoke.mockReset();
});
afterEach(() => {
  memory.clear();
  tauriApiMock.runtimeAvailable = false;
  tauriApiMock.invoke.mockReset();
});

describe('local-fs-handle store', () => {
  it('stores nothing of the picked folder a row stood for', async () => {
    tauriApiMock.runtimeAvailable = true;
    const record: LocalFsHandleRecord = { id: CURRENT_LOCAL_FS_HANDLE_ID, handle: fakeHandle('shop'), desktopRootPath: '/dev/shop', name: 'shop', createdAt: 0, lastAccessedAt: 0 };
    await putLocalFsHandle({ ...record, choice: { folder: '/dev', name: 'dev', count: 2, alsoIn: [], records: [record] } });
    expect(await getLocalFsHandle()).not.toHaveProperty('choice');
    expect((await listRecentLocalFsHandles())[0]).not.toHaveProperty('choice');
  });

  it('put → get round-trip', async () => {
    const record: LocalFsHandleRecord = {
      id: CURRENT_LOCAL_FS_HANDLE_ID,
      handle: fakeHandle('Notes'),
      name: 'Notes',
      createdAt: 1000,
      lastAccessedAt: 1000,
    };
    await putLocalFsHandle(record);
    const restored = await getLocalFsHandle();
    expect(restored?.name).toBe('Notes');
    expect(restored?.handle.name).toBe('Notes');
  });

  it('returns undefined after delete', async () => {
    await putLocalFsHandle({
      id: CURRENT_LOCAL_FS_HANDLE_ID,
      handle: fakeHandle('Tmp'),
      name: 'Tmp',
      createdAt: 1,
      lastAccessedAt: 1,
    });
    await deleteLocalFsHandle();
    expect(await getLocalFsHandle()).toBeUndefined();
  });

  it('updates only lastAccessedAt on touch', async () => {
    await putLocalFsHandle({
      id: CURRENT_LOCAL_FS_HANDLE_ID,
      handle: fakeHandle('A'),
      name: 'A',
      createdAt: 100,
      lastAccessedAt: 100,
    });
    const before = (await getLocalFsHandle())!;
    /* Waits for the clock to move rather than sleeping, so a coarse clock cannot tie. */
    await vi.waitFor(() => {
      if (Date.now() === before.lastAccessedAt) throw new Error('clock has not advanced yet');
    });
    await touchLocalFsHandle();
    const after = (await getLocalFsHandle())!;
    expect(after.createdAt).toBe(before.createdAt);
    expect(after.lastAccessedAt).toBeGreaterThan(before.lastAccessedAt);
    expect((await listRecentLocalFsHandles())[0].lastAccessedAt).toBe(after.lastAccessedAt);
  });

  it('does nothing on touch without a record', async () => {
    await touchLocalFsHandle();
    expect(await getLocalFsHandle()).toBeUndefined();
  });

  it('stores several ids separately', async () => {
    await putLocalFsHandle({
      id: 'current',
      handle: fakeHandle('A'),
      name: 'A',
      createdAt: 1,
      lastAccessedAt: 1,
    });
    await putLocalFsHandle({
      id: 'archive',
      handle: fakeHandle('B'),
      name: 'B',
      createdAt: 2,
      lastAccessedAt: 2,
    });
    expect((await getLocalFsHandle('current'))?.name).toBe('A');
    expect((await getLocalFsHandle('archive'))?.name).toBe('B');
  });

  it('dedupes recent vaults by lastAccessedAt and keeps twenty', async () => {
    for (let i = 0; i < 21; i += 1) {
      await putLocalFsHandle({
        id: `vault-${i}`,
        handle: fakeHandle(`Vault ${i}`),
        name: `Vault ${i}`,
        createdAt: i,
        lastAccessedAt: i,
      });
    }
    await putLocalFsHandle({
      id: 'vault-2',
      handle: fakeHandle('Vault 2'),
      name: 'Vault 2',
      createdAt: 2,
      lastAccessedAt: 40,
    });

    const names = (await listRecentLocalFsHandles()).map((record) => record.name);
    expect(names).toHaveLength(20);
    expect(names.slice(0, 3)).toEqual(['Vault 2', 'Vault 20', 'Vault 19']);
    expect(names.at(-1)).toBe('Vault 1');
  });

  it('gives a missing folder no place among the twenty, and never drops it', async () => {
    tauriApiMock.runtimeAvailable = true;
    tauriApiMock.invoke.mockImplementation(async (_command: string, args: { rootPath: string }) => {
      if (args.rootPath === '/gone/1') return false;
      if (args.rootPath === '/gone/2') throw new Error('No such file or directory');
      if (args.rootPath === '/work/3') throw new Error('vault-root-not-granted');
      return true;
    });
    const paths = ['/gone/1', '/gone/2', ...Array.from({ length: 21 }, (_, at) => `/work/${at + 1}`)];
    for (const [at, path] of paths.entries()) {
      await putLocalFsHandle({ id: CURRENT_LOCAL_FS_HANDLE_ID, handle: fakeHandle(path), desktopRootPath: path, name: path, createdAt: at, lastAccessedAt: at });
    }

    const kept = (await listRecentLocalFsHandles()).map((record) => record.desktopRootPath);
    expect(kept).toHaveLength(22);
    expect(kept).toEqual(expect.arrayContaining(['/gone/1', '/gone/2', '/work/3']));
    expect(kept).not.toContain('/work/1');
  });

  it('removes a recent vault by identity', async () => {
    const first: LocalFsHandleRecord = {
      id: 'current',
      handle: fakeHandle('Current'),
      name: 'Current',
      createdAt: 1,
      lastAccessedAt: 1,
    };
    const second: LocalFsHandleRecord = {
      id: 'archive',
      handle: fakeHandle('Archive'),
      name: 'Archive',
      createdAt: 2,
      lastAccessedAt: 2,
    };

    await putLocalFsHandle(first);
    await putLocalFsHandle(second);
    await forgetRecentLocalFsHandle({
      ...first,
      handle: fakeHandle('Current'),
    });

    expect((await listRecentLocalFsHandles()).map((record) => record.name)).toEqual([
      'Archive',
    ]);
    expect((await getLocalFsHandle('current'))?.name).toBe('Current');
  });

  it('keeps folders at different paths apart and collapses a reopened path', async () => {
    // Every record shares id 'current', so identity must come from the folder's path, not the id.
    tauriApiMock.runtimeAvailable = true;
    const record = (path: string, name: string, lastAccessedAt: number) => ({
      id: CURRENT_LOCAL_FS_HANDLE_ID,
      handle: fakeHandle(name),
      desktopRootPath: path,
      name,
      createdAt: 1,
      lastAccessedAt,
    });
    await putLocalFsHandle(record('/Users/dana/vault-a', 'Vault A', 1));
    await putLocalFsHandle(record('/Users/dana/vault-b', 'Vault B', 2));
    await putLocalFsHandle(record('/Users/dana/vault-a', 'Vault A', 3));

    const recent = await listRecentLocalFsHandles();
    expect(recent.map((item) => item.name)).toEqual(['Vault A', 'Vault B']);
  });

  it('reopens a folder from its path under the name it was saved with, as its chip shows it', async () => {
    tauriApiMock.runtimeAvailable = true;
    await putLocalFsHandle({
      id: CURRENT_LOCAL_FS_HANDLE_ID,
      handle: fakeHandle('Desktop Vault'),
      desktopRootPath: '/Users/dana/vaults/desktop',
      name: 'Desktop Vault',
      createdAt: 1,
      lastAccessedAt: 1,
    });

    const restored = await getLocalFsHandle();
    const recent = await listRecentLocalFsHandles();

    expect(restored?.name).toBe('Desktop Vault');
    expect(restored?.handle.name).toBe('Desktop Vault');
    expect(recent.map((record) => record.name)).toEqual(['Desktop Vault']);
    expect(recent[0].handle.name).toBe('Desktop Vault');
  });
});

describe('recordLocalFsHandleContents', () => {
  it('writes the counts onto the current record and its recent entry', async () => {
      await putLocalFsHandle({
        id: CURRENT_LOCAL_FS_HANDLE_ID,
        handle: fakeHandle('atlas'),
        name: 'atlas',
        createdAt: 1,
        lastAccessedAt: 1,
      });

      await recordLocalFsHandleContents({ docCount: 232, conceptCount: 41, sourceCount: 0, organizationDocumentCount: 0, taughtJobCount: 0, taughtJobNames: [], folderKind: null, mapSummary: SUMMARY });

      // The chooser reads the recent list while settings read the `current` record.
      const current = await getLocalFsHandle();
      expect(current?.docCount).toBe(232);
      expect(current?.conceptCount).toBe(41);
      expect(current?.countedAt).toBeTypeOf('number');

    const recent = await listRecentLocalFsHandles();
    expect(recent[0].docCount).toBe(232);
    expect(recent[0].conceptCount).toBe(41);
    expect(recent[0].mapSummary).toEqual(SUMMARY);
    expect(current?.mapSummary).toEqual(SUMMARY);
  });

  it('forgets the map picture with the folder, from the current record as well', async () => {
    tauriApiMock.runtimeAvailable = true;
    const folder = { id: CURRENT_LOCAL_FS_HANDLE_ID, handle: fakeHandle('gone'), desktopRootPath: '/Users/dana/gone', name: 'gone', createdAt: 1, lastAccessedAt: 1 };
    await putLocalFsHandle(folder);
    await recordLocalFsHandleContents({ docCount: 3, conceptCount: 2, sourceCount: 0, organizationDocumentCount: 0, taughtJobCount: 0, taughtJobNames: [], folderKind: 'code', mapSummary: SUMMARY });

    await forgetRecentLocalFsHandle(folder);

    expect(await listRecentLocalFsHandles()).toEqual([]);
    const current = await getLocalFsHandle();
    expect(current?.name).toBe('gone');
    expect(current?.mapSummary).toBeUndefined();
  });

  it('does nothing when there is no such record', async () => {
      // A count for an unstored folder would invent a chooser entry nobody opened.
      await recordLocalFsHandleContents({ docCount: 5, conceptCount: 2, sourceCount: 0, organizationDocumentCount: 0, taughtJobCount: 0, taughtJobNames: [], folderKind: null, mapSummary: SUMMARY });

    expect(await getLocalFsHandle()).toBeUndefined();
    expect(await listRecentLocalFsHandles()).toEqual([]);
  });
});

describe('the recent list survives concurrent writers', () => {
  it('allows a later record write after an earlier queued write rejects', async () => {
    vi.mocked(idbSet).mockRejectedValueOnce(new Error('Fixture storage rejection'));
    await expect(putLocalFsHandle({ id: 'current', handle: fakeHandle('Failed'), name: 'Failed', createdAt: 1, lastAccessedAt: 1 })).rejects.toThrow('Fixture storage rejection');
    await putLocalFsHandle({ id: 'current', handle: fakeHandle('Recovered'), name: 'Recovered', createdAt: 2, lastAccessedAt: 2 });
    expect((await getLocalFsHandle())?.name).toBe('Recovered');
    expect((await listRecentLocalFsHandles()).map((record) => record.name)).toEqual(['Recovered']);
  });

  it('preserves counts when a delayed touch overlaps their publication', async () => {
    const record: LocalFsHandleRecord = { id: 'current', handle: fakeHandle('A'), name: 'A', createdAt: 1, lastAccessedAt: 1 };
    await putLocalFsHandle(record);
    let began!: () => void;
    let release!: () => void;
    const started = new Promise<void>((resolve) => { began = resolve; });
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    vi.mocked(idbGet).mockImplementationOnce(async () => {
      const snapshot = memory.get('docs-vault:fs-handle:current');
      began();
      await blocked;
      return snapshot;
    });
    const touch = touchLocalFsHandle();
    await started;
    const count = recordLocalFsHandleContents({ docCount: 10, conceptCount: 3, sourceCount: 0, organizationDocumentCount: 0, taughtJobCount: 0, taughtJobNames: [], folderKind: null, mapSummary: SUMMARY });
    release();
    await Promise.all([touch, count]);
    const stored = await getLocalFsHandle();
    expect(stored?.docCount).toBe(10);
    expect(stored?.conceptCount).toBe(3);
    expect(stored?.lastAccessedAt).toBeGreaterThan(1);
  });

  it.each(['replace', 'delete'] as const)('does not revive an old record after a delayed touch and %s', async (operation) => {
    await putLocalFsHandle({ id: 'current', handle: fakeHandle('A'), name: 'A', createdAt: 1, lastAccessedAt: 1 });
    let began!: () => void;
    let release!: () => void;
    const started = new Promise<void>((resolve) => { began = resolve; });
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    vi.mocked(idbGet).mockImplementationOnce(async () => {
      const snapshot = memory.get('docs-vault:fs-handle:current');
      began();
      await blocked;
      return snapshot;
    });
    const touch = touchLocalFsHandle();
    await started;
    const later = operation === 'delete'
      ? deleteLocalFsHandle()
      : putLocalFsHandle({ id: 'current', handle: fakeHandle('B'), name: 'B', createdAt: 2, lastAccessedAt: 2 });
    release();
    await Promise.all([touch, later]);
    expect((await getLocalFsHandle())?.name).toBe(operation === 'delete' ? undefined : 'B');
  });

  /* Two unawaited writes must both land: the entry count decides whether the chooser opens. */
  it('keeps both folders when two writes are started without awaiting the first', async () => {
    // Neither awaited, as the vault-load path calls them.
    const first = putLocalFsHandle({
      id: 'a',
      handle: fakeHandle('atlas'),
      name: 'atlas',
      createdAt: 1,
      lastAccessedAt: 1,
    });
    const second = putLocalFsHandle({
      id: 'b',
      handle: fakeHandle('atlas-old'),
      name: 'atlas-old',
      createdAt: 2,
      lastAccessedAt: 2,
    });
    await Promise.all([first, second]);

    const recent = await listRecentLocalFsHandles();
    expect(recent.map((r) => r.name).sort()).toEqual(['atlas', 'atlas-old']);
    expect(recent).toHaveLength(2);
  });

  /* No forget-race case: the in-memory mock cannot interleave, so it would pass with the queue off. */
});

function desktopFolder(path: string, lastAccessedAt: number): LocalFsHandleRecord {
  const name = path.split('/').pop() ?? path;
  return { id: CURRENT_LOCAL_FS_HANDLE_ID, handle: fakeHandle(name), desktopRootPath: path, name, createdAt: 1, lastAccessedAt };
}

describe('a folder written again before its read keeps what its last read found', () => {
  beforeEach(() => {
    tauriApiMock.runtimeAvailable = true;
  });

  it('keeps the picture of a listed folder re-picked while another is current, when its read is cancelled', async () => {
    await putLocalFsHandle(desktopFolder('/Users/dana/atlas', 1));
    await recordLocalFsHandleContents({ docCount: 40, conceptCount: 12, sourceCount: 0, organizationDocumentCount: 0, taughtJobCount: 0, taughtJobNames: [], folderKind: 'code', mapSummary: SUMMARY });
    await putLocalFsHandle(desktopFolder('/Users/dana/other', 2));

    // The picker writes the folder bare before its read; the read is then cut short and writes nothing.
    await putLocalFsHandle(desktopFolder('/Users/dana/atlas', 3));

    const [atlas] = await listRecentLocalFsHandles();
    expect(atlas.desktopRootPath).toBe('/Users/dana/atlas');
    expect(atlas.lastAccessedAt).toBe(3);
    expect(atlas).toMatchObject({ docCount: 40, conceptCount: 12, taughtJobNames: [], folderKind: 'code', mapSummary: SUMMARY });
    expect((await getLocalFsHandle())?.mapSummary).toEqual(SUMMARY);
  });

  it('lets the new read replace the kept contents', async () => {
    await putLocalFsHandle(desktopFolder('/Users/dana/atlas', 1));
    await recordLocalFsHandleContents({ docCount: 40, conceptCount: 12, sourceCount: 0, organizationDocumentCount: 0, taughtJobCount: 0, taughtJobNames: [], folderKind: 'code', mapSummary: SUMMARY });
    await putLocalFsHandle(desktopFolder('/Users/dana/atlas', 2));
    const fresh: VaultMapSummary = {
      format: 2, counts: { project: 1, domain: 1, capability: 0, element: 0 }, nodes: 'AAE=', edges: 'AAE=', tree: 1, labels: [[1, 'sales']], held: [[1, 0]],
    };

    await recordLocalFsHandleContents({ docCount: 2, conceptCount: 2, sourceCount: 0, organizationDocumentCount: 0, taughtJobCount: 0, taughtJobNames: [], folderKind: null, mapSummary: fresh });

    const [atlas] = await listRecentLocalFsHandles();
    expect(atlas).toMatchObject({ docCount: 2, conceptCount: 2, mapSummary: fresh });
    expect(atlas.folderKind).toBeUndefined();
  });

  it('never gives one folder the contents of another', async () => {
    await putLocalFsHandle(desktopFolder('/Users/dana/atlas', 1));
    await recordLocalFsHandleContents({ docCount: 40, conceptCount: 12, sourceCount: 0, organizationDocumentCount: 0, taughtJobCount: 0, taughtJobNames: [], folderKind: 'code', mapSummary: SUMMARY });

    await putLocalFsHandle(desktopFolder('/Users/dana/fresh', 2));

    const fresh = await getLocalFsHandle();
    expect(fresh?.desktopRootPath).toBe('/Users/dana/fresh');
    expect(fresh?.mapSummary).toBeUndefined();
    expect(fresh?.docCount).toBeUndefined();
  });
});

describe('recordListedLocalFsHandleContents', () => {
  beforeEach(() => {
    tauriApiMock.runtimeAvailable = true;
  });

  it('writes a listed folder its picture without moving it in the list or touching another folder', async () => {
    await putLocalFsHandle(desktopFolder('/Users/dana/older', 1));
    await putLocalFsHandle(desktopFolder('/Users/dana/newer', 2));

    await recordListedLocalFsHandleContents(desktopFolder('/Users/dana/older', 1), { docCount: 9, conceptCount: 4, sourceCount: 0, organizationDocumentCount: 0, taughtJobCount: 2, taughtJobNames: ['Quotes', 'Replies'], folderKind: 'fde', mapSummary: SUMMARY });

    const recent = await listRecentLocalFsHandles();
    expect(recent.map((record) => record.desktopRootPath)).toEqual(['/Users/dana/newer', '/Users/dana/older']);
    expect(recent[1]).toMatchObject({ docCount: 9, conceptCount: 4, taughtJobNames: ['Quotes', 'Replies'], folderKind: 'fde', mapSummary: SUMMARY, lastAccessedAt: 1 });
    expect(recent[0].mapSummary).toBeUndefined();
    // The current record is the newer folder, so it is left alone.
    expect((await getLocalFsHandle())?.mapSummary).toBeUndefined();
  });

  it('writes the current record too when it is the same folder', async () => {
    await putLocalFsHandle(desktopFolder('/Users/dana/only', 1));

    await recordListedLocalFsHandleContents(desktopFolder('/Users/dana/only', 1), { docCount: 3, conceptCount: 1, sourceCount: 0, organizationDocumentCount: 0, taughtJobCount: 0, taughtJobNames: [], folderKind: 'code', mapSummary: SUMMARY });

    expect((await getLocalFsHandle())?.mapSummary).toEqual(SUMMARY);
  });

  it('does not bring back a folder removed while its read ran', async () => {
    const removed = desktopFolder('/Users/dana/removed', 1);
    await putLocalFsHandle(removed);
    await forgetRecentLocalFsHandle(removed);

    await recordListedLocalFsHandleContents(removed, { docCount: 3, conceptCount: 1, sourceCount: 0, organizationDocumentCount: 0, taughtJobCount: 0, taughtJobNames: [], folderKind: 'code', mapSummary: SUMMARY });

    expect(await listRecentLocalFsHandles()).toEqual([]);
  });
});
