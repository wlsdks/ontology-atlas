import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { pinnedDocsStorageKey, recentDocsStorageKey } from '@/entities/docs-vault';

import { useDocsVaultPersistence } from './use-docs-vault-persistence';

function folder(name: string): FileSystemDirectoryHandle {
  return { name } as FileSystemDirectoryHandle;
}

afterEach(() => window.localStorage.clear());

describe('useDocsVaultPersistence', () => {
  it('draws the pinned documents on its first render, so the tree under them never drops', () => {
    window.localStorage.setItem(pinnedDocsStorageKey('local:vault'), JSON.stringify(['domains/orders', 'capabilities/checkout']));
    const { result } = renderHook(() => useDocsVaultPersistence({ localVault: { handle: folder('vault') }, stored: true }));
    expect(result.current.pinnedSlugs).toEqual(['domains/orders', 'capabilities/checkout']);
  });

  it('still finds the pins kept under the folder\'s own name when screens call the map by its project', () => {
    window.localStorage.setItem(pinnedDocsStorageKey('local:atlas'), JSON.stringify(['domains/orders']));
    const handle = { name: 'shop', rootPath: '/work/shop/atlas' } as unknown as FileSystemDirectoryHandle;
    const { result } = renderHook(() => useDocsVaultPersistence({ localVault: { handle }, stored: true }));
    expect(result.current.pinnedSlugs).toEqual(['domains/orders']);
  });

  it('reads the other folder in the render that changes the open folder', () => {
    window.localStorage.setItem(pinnedDocsStorageKey('local:second'), JSON.stringify(['domains/catalog']));
    const { result, rerender } = renderHook(
      ({ name }) => useDocsVaultPersistence({ localVault: { handle: folder(name) }, stored: true }),
      { initialProps: { name: 'first' } },
    );
    expect(result.current.pinnedSlugs).toEqual([]);
    rerender({ name: 'second' });
    expect(result.current.pinnedSlugs).toEqual(['domains/catalog']);
  });

  it('keeps the example\'s recents and pins in the screen and writes no stored list', () => {
    window.localStorage.setItem(pinnedDocsStorageKey('local:'), JSON.stringify(['domains/elsewhere']));
    const before = JSON.stringify(Object.entries(window.localStorage));
    const { result } = renderHook(() => useDocsVaultPersistence({ localVault: { handle: null }, stored: false }));
    expect(result.current.pinnedSlugs).toEqual([]);
    act(() => {
      result.current.togglePin('domains/orders');
      result.current.rememberRecent('capabilities/checkout');
      result.current.rememberRecent('domains/orders');
    });
    expect(result.current.pinnedSlugs).toEqual(['domains/orders']);
    expect(result.current.recentSlugs).toEqual(['domains/orders', 'capabilities/checkout']);
    expect(JSON.stringify(Object.entries(window.localStorage))).toBe(before);
  });

  it('stores a renamed or deleted document in both lists in the same call that shows it', () => {
    window.localStorage.setItem(pinnedDocsStorageKey('local:vault'), JSON.stringify(['domains/orders', 'domains/catalog']));
    window.localStorage.setItem(recentDocsStorageKey('local:vault'), JSON.stringify(['domains/catalog', 'domains/orders']));
    const stored = (key: (scope: 'local:vault') => string) => JSON.parse(window.localStorage.getItem(key('local:vault'))!);
    const { result } = renderHook(() => useDocsVaultPersistence({ localVault: { handle: folder('vault') }, stored: true }));
    act(() => result.current.replaceInLists('domains/orders', 'domains/purchases'));
    expect(stored(pinnedDocsStorageKey)).toEqual(['domains/purchases', 'domains/catalog']);
    expect(stored(recentDocsStorageKey)).toEqual(['domains/catalog', 'domains/purchases']);
    expect(result.current.pinnedSlugs).toEqual(['domains/purchases', 'domains/catalog']);
    act(() => result.current.replaceInLists('domains/catalog', null));
    expect(stored(pinnedDocsStorageKey)).toEqual(['domains/purchases']);
    expect(stored(recentDocsStorageKey)).toEqual(['domains/purchases']);
    expect(result.current.recentSlugs).toEqual(['domains/purchases']);
  });
});
