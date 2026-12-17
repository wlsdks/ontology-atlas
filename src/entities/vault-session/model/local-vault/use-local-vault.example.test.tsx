import { act, renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ExampleSource } from './example-vault';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';

const tauri = vi.hoisted(() => ({
  tauriVaultPathExists: vi.fn(async () => true),
  listTauriDirectoryNames: vi.fn(async () => [] as string[]),
  getTauriVaultRootPath: vi.fn((h: { rootPath?: string }) => h?.rootPath),
  createTauriVaultHandle: vi.fn(),
  pickTauriVaultDirectory: vi.fn(),
}));

const store = vi.hoisted(() => ({
  getLocalFsHandle: vi.fn(async () => undefined),
  listRecentLocalFsHandles: vi.fn(async () => []),
  putLocalFsHandle: vi.fn(async () => {}),
  touchLocalFsHandle: vi.fn(async () => {}),
  forgetRecentLocalFsHandle: vi.fn(async () => {}),
  deleteLocalFsHandle: vi.fn(async () => {}),
  recordLocalFsHandleContents: vi.fn(async () => {}),
  verifyHandlePermission: vi.fn(async () => 'granted' as PermissionState),
}));


vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-handle', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-location', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => tauri);
vi.mock('@/entities/local-fs-handle', () => ({ CURRENT_LOCAL_FS_HANDLE_ID: 'current', ...store }));
vi.mock('@/entities/vault-session/model/held-folder/held-open', async (importOriginal) =>
  (await import('@/tests/helpers/fake-held-open')).fakedHeldOpenModule(importOriginal));
vi.mock('@/entities/vault-session/model/held-folder/folder-stamps', async (importOriginal) =>
  (await import('@/tests/helpers/fake-held-open')).fakedFolderStampsModule(importOriginal));

import { ExampleReadOnlyError, exampleFiles } from './example-vault';
import { heldOpens } from '@/tests/helpers/fake-held-open';
import { heldFolderThroughRust } from '@/tests/helpers/held-folder-through-rust';
import { useLocalVaultInternal } from './use-local-vault';
heldOpens.read.mockImplementation(async () => ({
  manifest: { version: '1', generatedAt: '', docs: [], backlinkSources: {}, tags: {}, tree: { name: 'root', path: '', type: 'dir' as const } },
}));


const REFUND = '---\nkind: capability\ntitle: Refund\n---\n\n# Refund\n\nMoney goes back.\n';

const example = {
  source: 'storefront',
  manifest: {
    version: '1',
    generatedAt: '',
    docs: [{ slug: 'capabilities/refund', path: 'samples/storefront/capabilities/refund.md', title: 'Refund', tags: [], frontmatter: { kind: 'capability' }, updatedAt: '2026-09-02', linksOut: [], excerpt: '', wordCount: 3 }],
    backlinkSources: {},
    tags: {},
    tree: { name: 'storefront', path: '', type: 'dir' },
  },
  content: { 'capabilities/refund': REFUND },
} as unknown as ExampleSource;

function folder(rootPath: string): LocalFsHandleRecord {
  const handle = { kind: 'directory', name: rootPath.split('/').pop(), rootPath } as unknown as FileSystemDirectoryHandle;
  return { id: 'current', handle, desktopRootPath: rootPath, name: rootPath, createdAt: 1, lastAccessedAt: 1 };
}

/** The example as the app's Rust code opens the files the page sends, and each document's file. */
heldOpens.readSent.mockImplementation(async (source) => {
  const sent = Object.fromEntries(
    exampleFiles(example).files.map((file) => [file.relativePath, { content: Buffer.from(file.bytes, 'base64').toString('utf8'), mtimeMs: file.mtimeMs }]),
  );
  const { manifest } = (await heldFolderThroughRust(sent, source.name)).mirror;
  const fileHandles = new Map(manifest.docs.flatMap((doc) => {
    const file = source.fileAt(doc.path);
    return file ? [[doc.slug, file] as const] : [];
  }));
  return { manifest, fileHandles };
});

async function openedExample() {
  const hook = renderHook(() => useLocalVaultInternal());
  await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
  vi.clearAllMocks();
  await act(() => hook.result.current.openExample(Promise.resolve(example)));
  return hook;
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('the example', () => {
  it('opens in memory as a loaded folder with no handle, and reads its documents from the bundle', async () => {
    const hook = await openedExample();
    const vault = hook.result.current;

    expect(vault.status).toBe('loaded');
    expect(vault.example).toBe(true);
    expect(vault.handle).toBeNull();
    expect(vault.manifest?.docs[0]).toMatchObject({ slug: 'capabilities/refund', path: 'capabilities/refund.md', mtime: Date.parse('2026-09-02') });
    await expect((await vault.fileHandles.get('capabilities/refund')!.getFile()).text()).resolves.toBe(REFUND);
    expect(store.putLocalFsHandle).not.toHaveBeenCalled();
    expect(store.recordLocalFsHandleContents).not.toHaveBeenCalled();
  });

  it('refuses every write and keeps the example as it was', async () => {
    const hook = await openedExample();
    const vault = () => hook.result.current;

    await expect(vault().saveDoc('capabilities/refund', 'changed')).rejects.toBeInstanceOf(ExampleReadOnlyError);
    await expect(vault().createDoc('capabilities/new', 'new')).rejects.toBeInstanceOf(ExampleReadOnlyError);
    await expect(vault().updateFrontmatter('capabilities/refund', { title: 'Changed' })).rejects.toBeInstanceOf(ExampleReadOnlyError);
    await expect(vault().deleteDoc('capabilities/refund')).rejects.toBeInstanceOf(ExampleReadOnlyError);
    await expect(vault().ensureAgentConfigs()).rejects.toBeInstanceOf(ExampleReadOnlyError);
    await expect(vault().fileHandles.get('capabilities/refund')!.createWritable()).rejects.toBeInstanceOf(ExampleReadOnlyError);

    expect(vault().status).toBe('loaded');
    expect(vault().example).toBe(true);
    expect(store.verifyHandlePermission).not.toHaveBeenCalled();
  });

  it('closes without touching the remembered folder or the folder list', async () => {
    const hook = await openedExample();

    await act(() => hook.result.current.close());

    expect(hook.result.current.status).toBe('idle');
    expect(hook.result.current.example).toBe(false);
    expect(hook.result.current.manifest).toBeNull();
    expect(store.deleteLocalFsHandle).not.toHaveBeenCalled();
    expect(store.listRecentLocalFsHandles).not.toHaveBeenCalled();
  });

  it('gives way whole to a folder the person opens', async () => {
    const hook = await openedExample();

    await act(() => hook.result.current.openRecent(folder('/Users/me/shop')));

    await waitFor(() => expect(hook.result.current.status).toBe('loaded'));
    expect(hook.result.current.example).toBe(false);
    expect(hook.result.current.manifest?.docs).toEqual([]);
    expect(hook.result.current.fileHandles.has('capabilities/refund')).toBe(false);
  });

  it('stays shut when a folder is chosen while it is still being fetched', async () => {
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
    let deliver: (source: ExampleSource) => void = () => {};
    const pending = new Promise<ExampleSource | null>((resolve) => { deliver = resolve; });
    let opening: Promise<string> = Promise.resolve('');
    act(() => { opening = hook.result.current.openExample(pending); });
    await act(() => hook.result.current.openRecent(folder('/Users/me/shop')));
    await act(async () => deliver(example));

    await expect(opening).resolves.toBe('superseded');
    expect(hook.result.current.example).toBe(false);
    expect(hook.result.current.manifest?.docs).toEqual([]);
  });

  it('says so when the example could not be fetched, and changes nothing', async () => {
    const hook = renderHook(() => useLocalVaultInternal());
    await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));

    let opening = '';
    await act(async () => { opening = await hook.result.current.openExample(Promise.resolve(null)); });

    expect(opening).toBe('missing');
    expect(hook.result.current.example).toBe(false);
    expect(hook.result.current.status).toBe('idle');
  });

  it('keeps the example named while a known folder that has gone missing fails to open', async () => {
    const hook = await openedExample();
    tauri.tauriVaultPathExists.mockResolvedValueOnce(false);

    await act(() => hook.result.current.openRecent(folder('/Users/me/gone')));

    expect(hook.result.current.status).toBe('error');
    expect(hook.result.current.errorCode).toBe('path-missing');
    expect(hook.result.current.example).toBe(true);
    expect(store.putLocalFsHandle).not.toHaveBeenCalled();
    expect(store.deleteLocalFsHandle).not.toHaveBeenCalled();
  });
});
