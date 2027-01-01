import { act, renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { OpenedFolder } from '@/shared/lib/open-vault/tree-facts-protocol';

/**
 * The **wiring** behind "picking a project opens the map inside it".
 *
 * ⚠️ `src-tauri/crates/folder-answers/src/picked_folder.rs` holds the rule itself, but a correct rule nobody
 * calls changes nothing. This file covers the part that was untested when the feature shipped: that
 * opening a folder actually consults it, opens the folder it names, registers **that** folder as the vault,
 * and reports the substitution so a screen can say so.
 *
 * Everything here is deliberately at the seam. It mocks the desktop bridge rather than the resolver,
 * so a regression that stopped calling the resolver — or called it and ignored the answer — fails
 * here rather than passing on the strength of the pure test next door.
 */

const mocks = vi.hoisted(() => ({
  /** What the native picker hands back — the folder the person actually chose. */
  pickedPath: '/Users/dana/my-product' as string | null,
  /** What Rust finds in the picked folder. */
  found: { projectRoot: null, map: null, mapElsewhere: null, holdsConcepts: false, isCode: false, atlasTaken: false } as OpenedFolder,
  /** Resolves the picker when called; null while the picker is still up. */
  releasePicker: null as (() => void) | null,
  holdPicker: false,
  /** Every handle `createTauriVaultHandle` was asked to build, in order. */
  createdHandles: [] as string[],
  opens: [] as Array<{ rootPath: string; picked: string | null }>,
  putRecords: [] as Array<{ name: string; desktopRootPath?: string }>,
}));

vi.mock('@/shared/lib/open-vault/tauri-open-vault-tree-facts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  readPickedFolder: async () => mocks.found,
}));
vi.mock('@/shared/lib/open-vault/tauri-open-vault', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  startOpenVault: async (rootPath: string, _onMessage: unknown, picked: string | null) => {
    mocks.opens.push({ rootPath, picked });
    throw new Error('read-failed');
  },
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => ({
  tauriVaultPathExists: async () => true,
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-handle', () => ({
  createTauriVaultHandle: (rootPath: string, name?: string) => {
    mocks.createdHandles.push(rootPath);
    return { name: name ?? rootPath, rootPath };
  },
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-location', () => ({
  pickTauriVaultDirectory: async () => (mocks.pickedPath === null ? null : { name: 'picked', __picked: true }),
  vaultRootRejectionReason: () => null,
}));
/** What a plain pick goes through first: it opens nothing, and the window opens the folder where there is no more to ask. */
vi.mock('@/shared/lib/projects-folder/tauri-projects-folder', () => ({
  pickProjectsFolder: async () => {
    if (mocks.holdPicker) await new Promise<void>((release) => { mocks.releasePicker = release; });
    return mocks.pickedPath === null ? null : { folder: mocks.pickedPath, isOpen: false };
  },
  folderChoices: async () => ({ kind: 'ok', value: { choices: [] } }),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({
  getTauriVaultRootPath: (handle: { __picked?: boolean; rootPath?: string } | null) =>
    handle?.__picked ? mocks.pickedPath : (handle?.rootPath ?? null),
  folderNameOnDisk: (handle: { rootPath?: string } | null) => (handle?.rootPath ?? mocks.pickedPath)?.split('/').at(-1),
}));

vi.mock('@/entities/local-fs-handle', async () => {
  const actual =
    await vi.importActual<typeof import('@/entities/local-fs-handle')>('@/entities/local-fs-handle');
  return {
    ...actual,
    putLocalFsHandle: async (record: { name: string; desktopRootPath?: string }) => {
      mocks.putRecords.push(record);
    },
    getLocalFsHandle: async () => null,
    listRecentLocalFsHandles: async () => [],
    deleteLocalFsHandle: async () => {},
    forgetRecentLocalFsHandle: async () => {},
    touchLocalFsHandle: async () => {},
  };
});

import { useLocalVaultInternal } from './use-local-vault';

const PLAIN: OpenedFolder = { projectRoot: null, map: null, mapElsewhere: null, holdsConcepts: false, isCode: false, atlasTaken: false };

beforeEach(() => {
  mocks.pickedPath = '/Users/dana/my-product';
  mocks.found = PLAIN;
  mocks.holdPicker = false;
  mocks.releasePicker = null;
  mocks.createdHandles = [];
  mocks.putRecords = [];
  mocks.opens = [];
});

describe('opening a folder: a person who picked a project expects the map inside it', () => {
  it('registers the map inside a project as the vault and says it opened a different folder', async () => {
    mocks.found = { ...PLAIN, map: 'atlas', isCode: true };
    const { result } = renderHook(() => useLocalVaultInternal());

    await act(async () => {
      await result.current.openAt(mocks.pickedPath!, { isOfChoice: false });
    });

    // The handle built for the vault is the folder inside, not the one the picker returned.
    expect(
      mocks.createdHandles,
      'opened the picked folder as is even after computing the redirect',
    ).toContain('/Users/dana/my-product/atlas');
    // ⚠️ Registration matters as much as opening: whatever lands here is what reopens next session
    // and what later writes are relative to.
    const registered = mocks.putRecords.at(-1);
    expect(registered?.name, 'every project\'s map folder is called atlas, so it is kept under the project\'s name').toBe('my-product');

    await waitFor(() =>
      expect(
        result.current.openedInsidePickedFolder,
        'silently opening another folder would not do what the product was told',
      ).toBe('/Users/dana/my-product'),
    );
  });

  it('names the picked folder to the app, and none for a folder opened from the list', async () => {
    mocks.found = { ...PLAIN, map: 'atlas', isCode: true };
    const { result } = renderHook(() => useLocalVaultInternal());
    await act(async () => {
      await result.current.openAt(mocks.pickedPath!, { isOfChoice: false });
    });
    await act(async () => {
      await result.current.openRecent({
        id: 'listed',
        handle: { name: 'atlas', rootPath: '/Users/dana/my-product' } as unknown as FileSystemDirectoryHandle,
        name: 'my-product',
        createdAt: 1,
        lastAccessedAt: 1,
      });
    });
    expect(mocks.opens).toEqual([
      { rootPath: '/Users/dana/my-product/atlas', picked: '/Users/dana/my-product' },
      { rootPath: '/Users/dana/my-product/atlas', picked: null },
    ]);
  });

  it('opens the picked folder as is and gives no notice when there is no map inside', async () => {
    const { result } = renderHook(() => useLocalVaultInternal());

    await act(async () => {
      await result.current.openAt(mocks.pickedPath!, { isOfChoice: false });
    });

    expect(mocks.createdHandles).not.toContain('/Users/dana/my-product/atlas');
    expect(
      result.current.openedInsidePickedFolder,
      'saying it opened another folder when it did not would leave nobody trusting that notice',
    ).toBeNull();
  });

  it('keeps a map picked by itself under the name of the project it stands in', async () => {
    mocks.pickedPath = '/Users/dana/my-product/docs/ontology';
    mocks.found = { ...PLAIN, map: '' };
    const { result } = renderHook(() => useLocalVaultInternal());

    await act(async () => {
      await result.current.openAt(mocks.pickedPath!, { isOfChoice: false });
    });

    expect(mocks.putRecords.at(-1)?.name).toBe('my-product');
    expect(result.current.openedInsidePickedFolder, 'the picked folder is the one that opened').toBeNull();
  });

  it('registers nothing for a cancelled picker', async () => {
    mocks.pickedPath = null;
    const { result } = renderHook(() => useLocalVaultInternal());

    await act(async () => {
      await result.current.open();
    });

    expect(mocks.putRecords, 'remembered as a vault a folder nobody picked').toHaveLength(0);
    expect(result.current.openedInsidePickedFolder).toBeNull();
  });
});

describe('opening a code folder that has no map yet', () => {
  it('opens it as it is, for the work in it, and asks nothing', async () => {
    mocks.found = { ...PLAIN, isCode: true };
    const { result } = renderHook(() => useLocalVaultInternal());

    await act(async () => {
      await result.current.openAt(mocks.pickedPath!, { isOfChoice: false });
    });

    expect(mocks.putRecords).toHaveLength(1);
    expect(result.current.pickedCodeProject).toBeNull();
    act(() => result.current.askForMapIn('/Users/dana/my-product', 'hand'));
    expect(result.current.pickedCodeProject).toEqual({ project: '/Users/dana/my-product', by: 'hand' });
  });

  it('asks first where a map stands under another name, which may be a sample', async () => {
    mocks.found = { ...PLAIN, isCode: true, mapElsewhere: 'docs-map' };
    const { result } = renderHook(() => useLocalVaultInternal());

    await act(async () => {
      await result.current.openAt(mocks.pickedPath!, { isOfChoice: false });
    });

    expect(result.current.pickedCodeProject).toEqual({ project: '/Users/dana/my-product', by: 'agent' });
    expect(mocks.putRecords).toHaveLength(0);
  });

  it('opens nothing and asks where a new map was to be made in it, which would be written among the code or not at all', async () => {
    mocks.found = { ...PLAIN, isCode: true };
    const { result } = renderHook(() => useLocalVaultInternal());

    await act(async () => {
      await result.current.open({ starter: { locale: 'en' } });
    });

    expect(result.current.pickedCodeProject).toEqual({ project: '/Users/dana/my-product', by: 'agent' });
    expect(mocks.putRecords).toHaveLength(0);
  });

  it('never diverts the folder a wiki was to be made in', async () => {
    mocks.found = { ...PLAIN, isCode: true };
    const { result } = renderHook(() => useLocalVaultInternal());

    await act(async () => {
      await result.current.open({ starter: { locale: 'en', shape: { map: false, wiki: true, organization: false } } });
    });

    expect(result.current.pickedCodeProject).toBeNull();
    expect(mocks.putRecords, 'the chosen wiki shape was dropped for a code map').toHaveLength(1);
  });

  it('keeps the open folder drawn while the picker is still up', async () => {
    mocks.holdPicker = true;
    const { result } = renderHook(() => useLocalVaultInternal());
    const before = result.current.status;

    let opening: Promise<unknown> = Promise.resolve();
    act(() => {
      opening = result.current.open();
    });
    await waitFor(() => expect(mocks.releasePicker).not.toBeNull());
    expect(result.current.status, 'the map was cleared before any folder was chosen').toBe(before);

    await act(async () => {
      mocks.releasePicker?.();
      await opening;
    });
  });
});
