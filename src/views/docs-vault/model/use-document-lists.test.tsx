import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import { heldVaultThroughRust, type HeldVaultThroughRust } from '@/tests/helpers/held-vault-through-rust';
import { waitFor } from '@/tests/helpers/wait-for';

import { useVaultManifest } from './use-vault-manifest';

const api = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: api.invoke,
}));

const FILES = {
  'architecture.md': '---\nkind: document\narchitecture_schema: architecture-profile/v1\ntitle: Profile\n---\n',
  'capabilities/pay.md': '---\nkind: capability\ntitle: Pay\n---\n',
  'domains/shop.md': '---\nkind: domain\ntitle: Shop\n---\n',
  'guide.md': '# Guide\n',
};

let failing = false;

async function open(files: Record<string, string> = FILES): Promise<HeldVaultThroughRust> {
  const folder = await heldVaultThroughRust(files);
  api.invoke.mockImplementation((command: string, args: unknown) =>
    failing ? Promise.reject(new Error('stopped')) : folder.invoke(command, args));
  return folder;
}

/** The reader's documents for the address `slug`, and every list it drew on the way. */
function reading(folder: HeldVaultThroughRust, slug: string | null) {
  const drawn: string[] = [];
  const wrapper = ({ children }: { children: ReactNode }) => <FixedLocalVault vault={folder.vault()}>{children}</FixedLocalVault>;
  const hook = renderHook(
    ({ querySlug }: { querySlug: string | null }) => {
      const vault = useVaultManifest({ querySlug, documentScope: 'ontology', initialCollection: 'ontology' });
      if (vault.listsSettled) {
        const list = vault.scopedDocs.map((doc) => doc.slug).join(' ');
        if (drawn.at(-1) !== list) drawn.push(list);
      }
      return vault;
    },
    { wrapper, initialProps: { querySlug: slug } },
  );
  return { ...hook, drawn };
}

describe('the documents the reader lists', () => {
  beforeEach(() => {
    failing = false;
    api.invoke.mockReset();
  });

  it('lists the documents that state a kind, and is not settled before Rust says which', async () => {
    const { result, drawn } = reading(await open(), null);
    expect(result.current.listsSettled).toBe(false);
    await waitFor(() => expect(result.current.listsSettled).toBe(true));
    expect(drawn).toEqual(['architecture capabilities/pay domains/shop']);
    expect([...result.current.lists.profiles]).toEqual(['architecture']);
  });

  it('keeps the list through a save: a new concept joins once it is judged, and nothing leaves', async () => {
    const folder = await open();
    const { result, rerender, drawn } = reading(folder, 'domains/shop');
    await waitFor(() => expect(result.current.listsSettled).toBe(true));
    await act(() => folder.save({ 'domains/new.md': '---\nkind: domain\ntitle: New\n---\n' }));
    rerender({ querySlug: 'domains/new' });
    // Opened as it is created: the document is read at once and is not taken for one outside the list.
    expect(result.current.selectedDoc?.title).toBe('New');
    expect(result.current.legacyDocumentMode).toBe(false);
    await waitFor(() => expect(result.current.scopedDocSlugs.has('domains/new')).toBe(true));
    expect(drawn).toEqual(['architecture capabilities/pay domains/shop', 'architecture capabilities/pay domains/new domains/shop']);
  });

  it('opens a document outside the concepts alone', async () => {
    const { result } = reading(await open(), 'guide');
    await waitFor(() => expect(result.current.legacyDocumentMode).toBe(true));
    expect(result.current.scopedDocs.map((doc) => doc.slug)).toEqual(['guide']);
  });

  it('lists every document of an organization folder, which has no concept', async () => {
    const { result } = reading(await open({ 'organization/roles/lead.md': '---\ntype: role\ntitle: Lead\n---\n', 'guide.md': '# Guide\n' }), 'organization/roles/lead');
    await waitFor(() => expect(result.current.listsSettled).toBe(true));
    expect(result.current.legacyDocumentMode).toBe(false);
    expect(result.current.scopedDocs.map((doc) => doc.slug)).toEqual(['guide', 'organization/roles/lead']);
  });

  it('finds the document an address from the packaged copy names, and settles on one that names none', async () => {
    const folder = await open();
    const packaged = reading(folder, 'ontology/domains/shop');
    expect(packaged.result.current.addressSettled).toBe(false);
    await waitFor(() => expect(packaged.result.current.selectedDoc?.slug).toBe('domains/shop'));
    expect(packaged.result.current.addressSettled).toBe(true);

    const gone = reading(folder, 'domains/gone');
    await waitFor(() => expect(gone.result.current.addressSettled).toBe(true));
    expect(gone.result.current.selectedDoc).toBeNull();
    expect(gone.result.current.selectedSlug).toBe('domains/gone');
  });

  it('shows every document rather than none when Rust does not answer', async () => {
    const folder = await open();
    failing = true;
    const { result } = reading(folder, null);
    await waitFor(() => expect(result.current.listsSettled).toBe(true));
    expect(result.current.scopedDocs).toHaveLength(Object.keys(FILES).length);
  });
});
