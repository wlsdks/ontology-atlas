import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';

/** The hidden files read since the last `clear`, by the path each was asked for. */
const opened = vi.hoisted(() => ({ paths: [] as string[], clear() { this.paths = []; } }));

const tauri = vi.hoisted(() => ({
  tauriVaultPathExists: vi.fn(async () => true),
  createTauriVaultHandle: vi.fn(),
  getTauriVaultRootPath: vi.fn((h: { rootPath?: string }) => h?.rootPath),
  pickTauriVaultDirectory: vi.fn(),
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

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-handle', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-location', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({ ...(await importOriginal<object>()), ...tauri }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-map-analysis-record', () => ({
  ABSENT_MAP_ANALYSIS_RECORD: { kind: 'absent' },
  nativeMapAnalysisRecord: tauri.nativeMapAnalysisRecord,
}));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  invoke: (await import('@/tests/helpers/fake-operations')).invokeOf({
    vault_activity_log: () => {
      opened.paths.push('.ontology-atlas/activity.jsonl');
      return { kind: 'absent' };
    },
    vault_agent_heartbeat: () => {
      opened.paths.push('.ontology-atlas/agent-activity.json');
      return { kind: 'absent' };
    },
    vault_agent_work: () => {
      opened.paths.push('.ontology-atlas/acp-work.jsonl');
      return { kind: 'absent' };
    },
  }),
}));
vi.mock('@/entities/local-fs-handle', () => ({ CURRENT_LOCAL_FS_HANDLE_ID: 'current', ...store }));
vi.mock('@/entities/vault-session/model/held-folder/held-open', async (importOriginal) =>
  (await import('@/tests/helpers/fake-held-open')).fakedHeldOpenModule(importOriginal));
vi.mock('@/shared/lib/open-vault/tauri-open-vault-tree-facts', async (importOriginal) =>
  (await import('@/tests/helpers/fake-held-open')).fakedMapSummaryModule(importOriginal));

import { heldOpens } from '@/tests/helpers/fake-held-open';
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

function snapshot(slugs: string[] = []) {
  return {
    manifest: {
      version: '1',
      generatedAt: '',
      docs: slugs.map((slug) => ({ slug })),
      backlinkSources: {},
      tags: {},
      tree: { name: 'root', path: '', type: 'dir' as const },
    } as never,
  };
}

const edited = { root: '/Users/dana/vault', rescan: false, changes: [{ path: 'notes/a.md', kind: 'file' as const, lastModified: 2, size: 4 }] };

async function openVault() {
  const handle = folder();
  store.getLocalFsHandle.mockResolvedValue({ id: 'current', handle, desktopRootPath: '/Users/dana/vault', name: 'vault', createdAt: 1, lastAccessedAt: 1 });
  const hook = renderHook(() => useLocalVaultInternal());
  await vi.waitFor(() => expect(hook.result.current.status).toBe('loaded'));
  heldOpens.read.mockClear();
  heldOpens.check.mockClear();
  return hook;
}

const openOf = (rootPath = '/Users/dana/vault') => heldOpens.opens.findLast((open) => open.rootPath === rootPath)!;

beforeEach(() => {
  heldOpens.read.mockResolvedValue(snapshot());
});

afterEach(() => {
  vi.clearAllMocks();
  heldOpens.reset();
});

describe('following the folder Rust holds', () => {
  it('shows the revision Rust tells without reading the folder again', async () => {
    const hook = await openVault();
    const next = snapshot(['notes/a']);

    act(() => openOf().tell(next));

    expect(hook.result.current.manifest).toBe(next.manifest);
    expect(heldOpens.read).not.toHaveBeenCalled();
    expect(heldOpens.check).not.toHaveBeenCalled();
  });

  it('leaves the notes of a watcher batch to Rust: the page reads nothing for them', async () => {
    const hook = await openVault();
    const before = hook.result.current.manifest;

    await act(() => hook.result.current.applyVaultChangeBatch(edited, hook.result.current.handle!));

    expect(hook.result.current.manifest).toBe(before);
    expect(heldOpens.read).not.toHaveBeenCalled();
    expect(heldOpens.check).not.toHaveBeenCalled();
  });

  it('rewrites the folder\'s map picture when a change moves a concept without changing the count, and only then', async () => {
    const withDomain = (domain: string) => ({
      manifest: {
        ...snapshot().manifest as object,
        docs: [
          { slug: 'shop', frontmatter: { kind: 'project' } },
          { slug: 'payments', frontmatter: { kind: 'domain' } },
          { slug: 'orders', frontmatter: { kind: 'domain' } },
          { slug: 'refund', frontmatter: { kind: 'capability', domain } },
        ],
      } as never,
    });
    heldOpens.read.mockResolvedValue(withDomain('payments'));
    await openVault();
    const written = () => store.recordLocalFsHandleContents.mock.calls.length;
    await vi.waitFor(() => expect(written()).toBe(1));

    act(() => openOf().tell(withDomain('orders')));
    await vi.waitFor(() => expect(written()).toBe(2));

    // The same map again writes nothing; the next change of it does.
    act(() => openOf().tell(withDomain('orders')));
    act(() => openOf().tell(withDomain('payments')));
    await vi.waitFor(() => expect(written()).toBe(3));
  });

  it('has Rust compare the folder on a rescan, and keeps the open and the screen when nothing moved', async () => {
    const hook = await openVault();
    const before = hook.result.current;
    await act(() => hook.result.current.applyVaultChangeBatch({ root: null, rescan: true, changes: [] }, hook.result.current.handle!));

    expect(heldOpens.check).toHaveBeenCalledTimes(1);
    expect(heldOpens.opens).toHaveLength(1);
    expect(hook.result.current).toBe(before);
  });

  it('shows a change a check found beside a revision Rust told in the same minute', async () => {
    const hook = await openVault();
    const own = snapshot(['notes/own']);
    act(() => openOf().tell(own, ['notes/own']));
    const missed = snapshot(['notes/own', 'notes/missed']);
    heldOpens.check.mockImplementationOnce(async (open) => open.tell(missed));

    await act(async () => {
      expect(await hook.result.current.syncWithDisk()).toBe(true);
    });

    expect(hook.result.current.manifest).toBe(missed.manifest);
    expect([...hook.result.current.consumeSelfWrittenSlugs(new Set(['notes/own', 'notes/missed']))]).toEqual(['notes/own']);
  });

  it('drops a revision told for the folder the app has since left', async () => {
    const hook = await openVault();
    const left = openOf();
    const next = folder('/Users/dana/other');
    heldOpens.read.mockResolvedValue(snapshot(['other']));

    await act(() => hook.result.current.openRecent({ id: 'other', handle: next, desktopRootPath: '/Users/dana/other', name: 'other', createdAt: 2, lastAccessedAt: 2 }));
    await vi.waitFor(() => expect(hook.result.current.status).toBe('loaded'));
    const otherManifest = hook.result.current.manifest;

    act(() => left.tell(snapshot(['notes/a'])));

    expect(left.closed).toBe(true);
    expect(hook.result.current.handle).toBe(next);
    expect(hook.result.current.manifest).toBe(otherManifest);
  });
});

describe('the hidden files the app reads again', () => {
  const allPaths = Object.values(SIDECAR_PATHS).flat().sort();

  /** Every hidden file read after one batch that named `dotPaths` and no document. */
  async function readAfter(hook: Awaited<ReturnType<typeof openVault>>, dotPaths: readonly string[]) {
    const changes = [...edited.changes, ...dotPaths.map((path) => ({ path, kind: 'file' as const, lastModified: 2, size: 1 }))];
    opened.clear();
    await act(() => hook.result.current.applyVaultChangeBatch({ ...edited, changes }, hook.result.current.handle!));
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
