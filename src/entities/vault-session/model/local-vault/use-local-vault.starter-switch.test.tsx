import { act, renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';

/**
 * The switcher's New runs while a folder is open: the starter lands in the new folder, the open
 * one is never written into, and a cancelled picker leaves the open folder as it was.
 */

const tauri = vi.hoisted(() => ({
  tauriVaultPathExists: vi.fn(async () => true),
  listTauriDirectoryNames: vi.fn(async () => [] as string[]),
  createTauriVaultHandle: vi.fn(),
  getTauriVaultRootPath: vi.fn((h: { rootPath?: string }) => h?.rootPath),
  pickTauriVaultDirectory: vi.fn(),
}));

const store = vi.hoisted(() => ({
  getLocalFsHandle: vi.fn(async () => undefined),
  listRecentLocalFsHandles: vi.fn(async () => [] as LocalFsHandleRecord[]),
  putLocalFsHandle: vi.fn(async () => {}),
  touchLocalFsHandle: vi.fn(async () => {}),
  forgetRecentLocalFsHandle: vi.fn(async () => {}),
  deleteLocalFsHandle: vi.fn(async () => {}),
  recordLocalFsHandleContents: vi.fn(async () => {}),
  verifyHandlePermission: vi.fn<() => Promise<PermissionState>>(async () => 'granted'),
}));

/** One "disk" per folder root: vault-relative path → content. */
const disks = vi.hoisted(() => new Map<string, Map<string, string>>());

function diskOf(root: string): Map<string, string> {
  let disk = disks.get(root);
  if (!disk) {
    disk = new Map();
    disks.set(root, disk);
  }
  return disk;
}

/** A manifest built from the handle's own disk, as the real builder reads only that folder. */
function buildFromDisk(handle: { rootPath: string }) {
  const docs = [...diskOf(handle.rootPath).keys()]
    .filter((path) => path.endsWith('.md') && !path.startsWith('.'))
    .map((path) => ({ slug: path.replace(/\.md$/, ''), frontmatter: {} }));
  return {
    build: {
      manifest: { version: '1', generatedAt: '', docs, backlinksDetail: {}, tags: {}, tree: { name: 'root', path: '', type: 'dir' as const } },
      fileHandles: new Map(docs.map((doc) => [doc.slug, {}])),
      imageHandles: new Map(),
      sourceHandles: new Map(),
      fingerprint: `fp-${handle.rootPath}-${docs.length}`,
    },
    entries: [],
  };
}


vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-handle', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-location', () => tauri);
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => tauri);
vi.mock('@/entities/local-fs-handle', () => ({ CURRENT_LOCAL_FS_HANDLE_ID: 'current', ...store }));
vi.mock('@/entities/vault-session/model/held-folder/held-open', async (importOriginal) =>
  (await import('@/tests/helpers/fake-held-open')).fakedHeldOpenModule(importOriginal));
vi.mock('@/entities/vault-session/model/held-folder/folder-stamps', async (importOriginal) =>
  (await import('@/tests/helpers/fake-held-open')).fakedFolderStampsModule(importOriginal));

import { heldOpens } from '@/tests/helpers/fake-held-open';
import { useLocalVaultInternal } from './use-local-vault';

const OPEN_ROOT = '/Users/dana/dev/shop/atlas';
const NEW_ROOT = '/Users/dana/Ontology Atlas/my-ontology';

/** A directory handle over one folder's disk, answering like the Tauri handle (NotFoundError when absent). */
function folder(rootPath: string, prefix = ''): FileSystemDirectoryHandle {
  const disk = diskOf(rootPath);
  const at = (child: string) => (prefix ? `${prefix}/${child}` : child);
  return {
    kind: 'directory',
    name: prefix ? prefix.split('/').pop() : rootPath.split('/').pop(),
    rootPath,
    async getDirectoryHandle(child: string, options: { create?: boolean } = {}) {
      const path = at(child);
      const known = disk.has(`${path}/`) || [...disk.keys()].some((file) => file.startsWith(`${path}/`));
      if (!known && !options.create) throw new DOMException(`Directory not found: ${path}`, 'NotFoundError');
      if (!known) disk.set(`${path}/`, '');
      return folder(rootPath, path);
    },
    async getFileHandle(child: string, options: { create?: boolean } = {}) {
      const path = at(child);
      if (!disk.has(path)) {
        if (!options.create) throw new DOMException(`File not found: ${path}`, 'NotFoundError');
        disk.set(path, '');
      }
      return {
        kind: 'file',
        name: child,
        async getFile() {
          return new File([disk.get(path) ?? ''], child);
        },
        async createWritable() {
          let content = '';
          return {
            async write(chunk: string) {
              content += chunk;
            },
            async close() {
              disk.set(path, content);
            },
          };
        },
      };
    },
  } as unknown as FileSystemDirectoryHandle;
}

function record(rootPath: string): LocalFsHandleRecord {
  return { id: 'current', handle: folder(rootPath), desktopRootPath: rootPath, name: rootPath.split('/').pop()!, createdAt: 1, lastAccessedAt: 1 };
}

const files = (root: string) => [...diskOf(root).keys()].filter((path) => !path.endsWith('/')).sort();

async function withOpenFolder() {
  diskOf(OPEN_ROOT).set('project.md', '# Shop\n');
  diskOf(OPEN_ROOT).set('domains/checkout.md', '# Checkout\n');
  const hook = renderHook(() => useLocalVaultInternal());
  await waitFor(() => expect(hook.result.current.restoreAttempted).toBe(true));
  await act(async () => {
    await hook.result.current.openRecent(record(OPEN_ROOT));
  });
  expect(hook.result.current.status).toBe('loaded');
  return hook;
}

beforeEach(() => {
  disks.clear();
  store.verifyHandlePermission.mockResolvedValue('granted');
  heldOpens.read.mockImplementation(async (root) => buildFromDisk(root as unknown as { rootPath: string }).build as never);
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('useLocalVaultInternal: a new folder made while another is open', () => {
  it('writes the starter into the new folder only and shows it', async () => {
    const hook = await withOpenFolder();
    const before = files(OPEN_ROOT);

    let result: Awaited<ReturnType<typeof hook.result.current.openRecent>> | undefined;
    await act(async () => {
      result = await hook.result.current.openRecent(record(NEW_ROOT), {
        starter: { locale: 'en', shape: { map: false, wiki: false, organization: true } },
      });
    });

    expect(result).toMatchObject({ opened: true, starterError: null });
    expect(files(NEW_ROOT)).toContain('organization/_template.md');
    expect(files(OPEN_ROOT)).toEqual(before);
    expect((hook.result.current.handle as unknown as { rootPath: string }).rootPath).toBe(NEW_ROOT);
    expect(hook.result.current.manifest?.docs.map((doc) => doc.slug)).toEqual(['organization/_template']);
  });

  it('a picked folder gets the starter through the picker, and the open folder stays untouched', async () => {
    const hook = await withOpenFolder();
    const before = files(OPEN_ROOT);
    tauri.pickTauriVaultDirectory.mockResolvedValueOnce(folder(NEW_ROOT));

    let result: Awaited<ReturnType<typeof hook.result.current.open>> | undefined;
    await act(async () => {
      result = await hook.result.current.open({ starter: { locale: 'en', shape: { map: false, wiki: true, organization: false } } });
    });

    expect(result).toMatchObject({ opened: true, starterError: null });
    expect(files(NEW_ROOT)).toContain('wiki/_template.md');
    expect(files(NEW_ROOT)).not.toContain('project.md');
    expect(files(OPEN_ROOT)).toEqual(before);
    expect((hook.result.current.handle as unknown as { rootPath: string }).rootPath).toBe(NEW_ROOT);
  });

  it('a cancelled picker keeps the open folder loaded and writes nothing', async () => {
    const hook = await withOpenFolder();
    const before = files(OPEN_ROOT);
    tauri.pickTauriVaultDirectory.mockResolvedValueOnce(null);

    let result: Awaited<ReturnType<typeof hook.result.current.open>> | undefined;
    await act(async () => {
      result = await hook.result.current.open({ starter: { locale: 'en' } });
    });

    expect(result).toMatchObject({ opened: false });
    expect(hook.result.current.status).toBe('loaded');
    expect((hook.result.current.handle as unknown as { rootPath: string }).rootPath).toBe(OPEN_ROOT);
    expect(files(OPEN_ROOT)).toEqual(before);
  });
});
