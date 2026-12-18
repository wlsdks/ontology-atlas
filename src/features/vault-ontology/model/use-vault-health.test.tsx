import { render, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { FolderHealthAnswer } from '@/shared/lib/open-vault/graph-protocol';
import { FixedLocalVault, type FixedVault } from '@/tests/helpers/fixed-local-vault';
import { heldVaultThroughRust } from '@/tests/helpers/held-vault-through-rust';

const api = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: api.invoke,
}));

import { useVaultHealth } from './use-vault-health';

const FILES = {
  'domains/core.md': '---\nkind: domain\ncapabilities: [capabilities/one]\n---\n',
  'capabilities/one.md': '---\nkind: capability\ndomain: domains/core\n---\n',
};

let drawn: (FolderHealthAnswer | null)[] = [];
function Reader() {
  drawn.push(useVaultHealth());
  return null;
}
const page = (vault: FixedVault) => <FixedLocalVault vault={vault}><Reader /></FixedLocalVault>;
const concepts = (health: FolderHealthAnswer | null | undefined) => health?.checks.find((check) => check.id === 'vault_present')?.count ?? null;

describe('useVaultHealth', () => {
  beforeEach(() => {
    drawn = [];
    api.invoke.mockReset();
  });

  it('is unknown, never an empty folder, until Rust answers, and keeps its answer through a save', async () => {
    const folder = await heldVaultThroughRust(FILES);
    api.invoke.mockImplementation((command: string, args: unknown) => folder.invoke(command, args));
    const { rerender } = render(page(folder.vault()));
    expect(drawn.every((health) => health === null)).toBe(true);
    await waitFor(() => expect(concepts(drawn.at(-1))).toBe(2));

    const first = drawn.length;
    await folder.save({ 'capabilities/two.md': '---\nkind: capability\n---\n' });
    rerender(page(folder.vault()));
    await waitFor(() => expect(concepts(drawn.at(-1))).toBe(3));
    expect(new Set(drawn.slice(first).map(concepts))).toEqual(new Set([2, 3]));
    expect(drawn.at(-1)!.islands).toEqual([['capabilities/two']]);
  });

  it('never shows one folder the health of another', async () => {
    const folder = await heldVaultThroughRust(FILES);
    api.invoke.mockImplementation((command: string, args: unknown) => folder.invoke(command, args));
    const { rerender } = render(page(folder.vault()));
    await waitFor(() => expect(concepts(drawn.at(-1))).toBe(2));
    rerender(page({ status: 'loading', isReloadingSameVault: false, handle: null, manifest: null }));
    expect(drawn.at(-1)).toBeNull();
  });
});
