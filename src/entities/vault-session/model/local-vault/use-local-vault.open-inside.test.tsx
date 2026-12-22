import { act, renderHook } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The **wiring** behind "picking a project opens the map inside it".
 *
 * ⚠️ `resolve-picked-vault-folder.test.ts` already holds the rule itself, but a correct rule nobody
 * calls changes nothing. This file covers the part that was untested when the feature shipped: that
 * `open()` actually consults it, opens the folder it names, registers **that** folder as the vault,
 * and reports the substitution so a screen can say so.
 *
 * Everything here is deliberately at the seam. It mocks the desktop bridge rather than the resolver,
 * so a regression that stopped calling the resolver — or called it and ignored the answer — fails
 * here rather than passing on the strength of the pure test next door.
 */

const mocks = vi.hoisted(() => ({
  /** What the native picker hands back — the folder the person actually chose. */
  pickedPath: '/Users/dana/my-product' as string | null,
  /** Directory listings by absolute path; a missing key means "not a directory". */
  listings: {} as Record<string, string[]>,
  /** Every entry name of a folder, files included, by absolute path. */
  entries: {} as Record<string, string[]>,
  /** Resolves the picker when called; null while the picker is still up. */
  releasePicker: null as (() => void) | null,
  holdPicker: false,
  /** Every handle `createTauriVaultHandle` was asked to build, in order. */
  createdHandles: [] as string[],
  putRecords: [] as Array<{ name: string; desktopRootPath?: string }>,
}));

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-files', () => ({
  listTauriDirectoryNames: async (rootPath: string) => {
    const names = mocks.listings[rootPath];
    if (!names) throw new Error(`not a directory: ${rootPath}`);
    return names;
  },
  listTauriEntryNames: async (rootPath: string) => mocks.entries[rootPath] ?? [],
  tauriVaultPathExists: async () => true,
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-handle', () => ({
  createTauriVaultHandle: (rootPath: string) => {
    mocks.createdHandles.push(rootPath);
    return { name: rootPath };
  },
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-location', () => ({
  pickTauriVaultDirectory: async () => {
    if (mocks.holdPicker) await new Promise<void>((release) => { mocks.releasePicker = release; });
    return mocks.pickedPath === null ? null : { name: 'picked', __picked: true };
  },
  vaultRootRejectionReason: () => null,
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({
  getTauriVaultRootPath: (handle: { __picked?: boolean; name?: string } | null) =>
    handle?.__picked ? mocks.pickedPath : (handle?.name ?? null),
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

const MAP_FILES = ['orders.md', 'billing.md'];

beforeEach(() => {
  mocks.pickedPath = '/Users/dana/my-product';
  mocks.listings = {};
  mocks.entries = {};
  mocks.holdPicker = false;
  mocks.releasePicker = null;
  mocks.createdHandles = [];
  mocks.putRecords = [];
});

describe('opening a folder: a person who picked a project expects the map inside it', () => {
  it('registers the map inside a project as the vault and says it opened a different folder', async () => {
    mocks.listings['/Users/dana/my-product/atlas'] = MAP_FILES;
    const { result } = renderHook(() => useLocalVaultInternal());

    await act(async () => {
      await result.current.open();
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

  it('opens the picked folder as is and gives no notice when there is no map inside', async () => {
    // No `atlas` listing at all — the picked folder is the vault on its own terms.
    const { result } = renderHook(() => useLocalVaultInternal());

    await act(async () => {
      await result.current.open();
    });

    expect(mocks.createdHandles).not.toContain('/Users/dana/my-product/atlas');
    expect(
      result.current.openedInsidePickedFolder,
      'saying it opened another folder when it did not would leave nobody trusting that notice',
    ).toBeNull();
  });

  it('does not switch to a source folder that merely shares the name', async () => {
    mocks.listings['/Users/dana/my-product/atlas'] = ['index.ts', 'render.ts'];
    const { result } = renderHook(() => useLocalVaultInternal());

    await act(async () => {
      await result.current.open();
    });

    expect(
      mocks.createdHandles,
      'opening a source folder as a vault shows an empty map and nobody can tell why',
    ).not.toContain('/Users/dana/my-product/atlas');
    expect(result.current.openedInsidePickedFolder).toBeNull();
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
  it('opens nothing and asks to confirm a map beside the code', async () => {
    mocks.entries['/Users/dana/my-product'] = ['package.json', 'src', 'README.md'];
    const { result } = renderHook(() => useLocalVaultInternal());

    await act(async () => {
      await result.current.open();
    });

    expect(mocks.putRecords, 'the code folder itself became the map, so the agent writes among the code').toHaveLength(0);
    expect(result.current.pickedCodeProject).toBe('/Users/dana/my-product');
  });

  it('never diverts the folder a creation door picked, whose shape the person already chose', async () => {
    mocks.entries['/Users/dana/my-product'] = ['package.json', 'src'];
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
