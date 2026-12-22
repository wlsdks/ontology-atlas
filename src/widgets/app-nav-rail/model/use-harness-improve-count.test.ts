// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useHarnessImproveCount } from './use-harness-improve-count';

const HANDLE = { rootPath: '/vaults/atlas' };
const DOCS = [
  { frontmatter: { kind: 'project', slug: 'atlas' } },
  { frontmatter: { kind: 'capability', slug: 'map' } },
];

const mocks = vi.hoisted(() => ({
  mode: 'local',
  status: 'loaded',
  binding: null as { projectSlug: string; rootPath: string } | null,
  bindingCalls: [] as string[][],
  roots: [] as Array<string | null>,
  badgeCount: 2,
}));

vi.mock('@/entities/vault-session', () => ({
  useDataSourceMode: () => mocks.mode,
  useLocalVaultState: () => ({ handle: HANDLE, status: mocks.status }),
  useOpenFolderManifest: () => ({ docs: DOCS }),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', () => ({
  getTauriVaultRootPath: (handle: { rootPath: string }) => handle.rootPath,
}));
vi.mock('@/features/harness-report/model/use-harness-report', () => ({
  resolveSourceBinding: async (_handle: unknown, slugs: string[]) => {
    mocks.bindingCalls.push(slugs);
    return mocks.binding;
  },
  goneSourceProject: async () => null,
}));
vi.mock('@/entities/harness-improve', () => ({
  useHarnessImprove: (root: string | null) => {
    mocks.roots.push(root);
    return root === null
      ? { load: { status: 'unavailable' }, actions: {} }
      : { load: { status: 'ready', state: { badgeCount: mocks.badgeCount } }, actions: {} };
  },
}));

describe('useHarnessImproveCount', () => {
  beforeEach(() => {
    mocks.mode = 'local';
    mocks.status = 'loaded';
    mocks.binding = null;
    mocks.bindingCalls = [];
    mocks.roots = [];
  });

  it('reads the repository the folder is bound to and returns its count', async () => {
    mocks.binding = { projectSlug: 'atlas', rootPath: '/repos/atlas' };
    const { result } = renderHook(() => useHarnessImproveCount());
    await waitFor(() => expect(result.current).toBe(2));
    expect(mocks.bindingCalls[0]).toEqual(['atlas']);
    expect(mocks.roots).toContain('/repos/atlas');
  });

  it('counts nothing without one bound repository', async () => {
    const { result } = renderHook(() => useHarnessImproveCount());
    await waitFor(() => expect(mocks.bindingCalls).toHaveLength(1));
    expect(result.current).toBe(0);
    expect(mocks.roots.every((root) => root === null)).toBe(true);
  });

  it('reads nothing before the folder is loaded', () => {
    mocks.status = 'opening';
    const { result } = renderHook(() => useHarnessImproveCount());
    expect(result.current).toBe(0);
    expect(mocks.bindingCalls).toHaveLength(0);
  });
});
