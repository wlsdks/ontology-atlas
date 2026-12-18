import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { VaultManifest } from '@/entities/docs-vault';

const mocks = vi.hoisted(() => ({
  vault: {
    status: 'loading',
    manifest: null as VaultManifest | null,
    partialTotal: 0,
    arrivalStore: {
      get: (): VaultManifest | null => null,
      version: (): number => 0,
      set: () => undefined,
      subscribe: () => () => undefined,
    },
    isReloadingSameVault: false,
    restoreAttempted: true,
  },
}));

vi.mock('use-intl', async (importOriginal) => ({
  ...(await importOriginal<typeof import('use-intl')>()),
  useLocale: () => 'en',
}));
vi.mock('@/entities/vault-session/model/vault-provider/local-vault-context', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/vault-session/model/vault-provider/local-vault-context')>()),
  useLocalVault: () => mocks.vault,
  useLocalVaultState: () => mocks.vault,
  useLocalVaultActions: () => mocks.vault,
}));

// The rows Rust sent of a folder still arriving.
vi.mock('@/entities/vault-session', async (importOriginal) => {
  const { folderOfDocs } = await import('@/tests/helpers/ontology-through-rust');
  const { ontology } = await folderOfDocs([{ slug: 'domains/arriving-only', frontmatter: { kind: 'domain', title: 'Arriving only' } }]);
  return {
    ...(await importOriginal<typeof import('@/entities/vault-session')>()),
    heldFolderOf: (held: VaultManifest | null) => (held ? { ontology } : null),
    ontologyOfManifest: () => ontology,
  };
});

import { useArrivingOntologyInsight, useOntologyInsight } from './use-ontology-insight';
import { useVaultOntology } from './use-vault-ontology';

const manifest = {
  version: '1',
  generatedAt: '2026-10-02T00:00:00.000Z',
  docs: [
    {
      path: 'domains/arriving-only.md',
      slug: 'domains/arriving-only',
      title: 'Arriving only',
      tags: [],
      frontmatter: { kind: 'domain', title: 'Arriving only' },
      headings: [],
      excerpt: '',
      wordCount: 0,
      updatedAt: '2026-10-02T00:00:00.000Z',
      linksOut: [],
    },
  ],
  backlinksDetail: {},
  tags: {},
  tree: { name: 'root', path: '', type: 'dir', children: [] },
} as unknown as VaultManifest;

const holds = (nodes: ReadonlyArray<{ id: string }> | undefined) =>
  Boolean(nodes?.some((node) => node.id === 'domain:arriving-only'));

describe('a folder that is still arriving', () => {
  it('reaches only the map: insights and every other reader wait for the whole folder', () => {
    mocks.vault = {
      ...mocks.vault,
      status: 'loading',
      manifest: null,
      partialTotal: 1,
      arrivalStore: { ...mocks.vault.arrivalStore, get: () => manifest, version: () => 1 },
    };
    const arriving = renderHook(() => ({
      map: useArrivingOntologyInsight(),
      insights: useOntologyInsight().insight,
      ontology: useVaultOntology(),
    }));

    expect(holds(arriving.result.current.map?.nodes)).toBe(true);
    expect(holds(arriving.result.current.insights?.nodes)).toBe(false);
    expect(arriving.result.current.ontology.nodes).toEqual([]);

    mocks.vault = { ...mocks.vault, status: 'loaded', manifest, partialTotal: 0 };
    arriving.rerender();
    expect(arriving.result.current.map).toBeNull();
    expect(holds(arriving.result.current.insights?.nodes)).toBe(true);
  });
});
