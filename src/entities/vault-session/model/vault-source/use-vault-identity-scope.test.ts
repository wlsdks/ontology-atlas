import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  mode: 'local',
  status: 'loaded',
  handle: null as FileSystemDirectoryHandle | null,
}));

vi.mock('./use-data-source-mode', () => ({
  useDataSourceMode: () => mocks.mode,
}));
vi.mock('../vault-provider/LocalVaultProvider', () => {
  const readVault = () => ({ status: mocks.status, handle: mocks.handle });
  return {
    useLocalVault: readVault,
    useLocalVaultState: readVault,
    useLocalVaultActions: readVault,
  };
});



import {
  useVaultIdentityScope,
  useVaultSessionIdentityScope,
} from './use-vault-identity-scope';

function handle(name: string): FileSystemDirectoryHandle {
  return { kind: 'directory', name } as FileSystemDirectoryHandle;
}

describe('useVaultIdentityScope', () => {
  it('keeps the persisted scope stable for different handles with the same folder name', () => {
    mocks.handle = handle('ontology');
    const { result, rerender } = renderHook(() => useVaultIdentityScope());
    expect(result.current).toBe('local:ontology');

    mocks.handle = handle('ontology');
    rerender();
    expect(result.current).toBe('local:ontology');
  });

  it('keeps the saved keys of a folder that screens call by its project', () => {
    mocks.handle = { ...handle('shop'), rootPath: '/work/shop/atlas' } as FileSystemDirectoryHandle;
    expect(renderHook(() => useVaultIdentityScope()).result.current).toBe('local:atlas');
  });

  it('distinguishes same-name handles for transient session state', () => {
    const firstHandle = handle('ontology');
    const secondHandle = handle('ontology');
    mocks.handle = firstHandle;
    const { result, rerender } = renderHook(() => useVaultSessionIdentityScope());
    const firstIdentity = result.current;

    rerender();
    expect(result.current).toBe(firstIdentity);

    mocks.status = 'loading';
    rerender();
    expect(result.current).toBe(firstIdentity);
    mocks.status = 'loaded';
    rerender();
    expect(result.current).toBe(firstIdentity);

    mocks.handle = secondHandle;
    rerender();
    expect(result.current).not.toBe(firstIdentity);
    expect(firstIdentity).toMatch(/^local:ontology#\d+$/);
    expect(result.current).toMatch(/^local:ontology#\d+$/);
  });
});
