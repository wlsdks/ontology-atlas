import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { PINNED_DOCS_STORAGE_PREFIX } from '@/widgets/docs-vault';

import { useDocsVaultPersistence } from './use-docs-vault-persistence';

function folder(name: string): FileSystemDirectoryHandle {
  return { name } as FileSystemDirectoryHandle;
}

afterEach(() => window.localStorage.clear());

describe('useDocsVaultPersistence', () => {
  it('draws the pinned documents on its first render, so the tree under them never drops', () => {
    window.localStorage.setItem(`${PINNED_DOCS_STORAGE_PREFIX}local:vault`, JSON.stringify(['domains/orders', 'capabilities/checkout']));
    const { result } = renderHook(() => useDocsVaultPersistence({ localVault: { handle: folder('vault') }, stored: true }));
    expect(result.current.pinnedSlugs).toEqual(['domains/orders', 'capabilities/checkout']);
  });

  it('reads the other folder in the render that changes the open folder', () => {
    window.localStorage.setItem(`${PINNED_DOCS_STORAGE_PREFIX}local:second`, JSON.stringify(['domains/catalog']));
    const { result, rerender } = renderHook(
      ({ name }) => useDocsVaultPersistence({ localVault: { handle: folder(name) }, stored: true }),
      { initialProps: { name: 'first' } },
    );
    expect(result.current.pinnedSlugs).toEqual([]);
    rerender({ name: 'second' });
    expect(result.current.pinnedSlugs).toEqual(['domains/catalog']);
  });

  it('keeps the example\'s recents and pins in the screen and writes no stored list', () => {
    window.localStorage.setItem(`${PINNED_DOCS_STORAGE_PREFIX}local:`, JSON.stringify(['domains/elsewhere']));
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
});
