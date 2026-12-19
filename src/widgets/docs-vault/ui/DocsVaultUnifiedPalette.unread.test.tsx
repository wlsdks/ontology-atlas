import { act, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import type { VaultDoc } from '@/entities/docs-vault';
import type { OpenVaultRevisionState } from '@/features/vault-ontology';
import type { VaultIndexAnswer, VaultIndexStatus } from '@/shared/lib/vault-folder/vault-index/tauri-vault-index';
import { documentRowsThroughRust } from '@/tests/helpers/document-rows-through-rust';
import { resetTauriApiMock } from '@/tests/helpers/tauri-invoke-calls';

/**
 * The palette over the real index and ranking hooks, with a finished index whose answer is held
 * open, refused or given: "not found anywhere" is an answer and never stands for a missing one.
 */

const api = vi.hoisted(() => ({ runtimeAvailable: false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: api.invoke, isTauri: () => api.runtimeAvailable }));
const index = vi.hoisted(() => ({ search: vi.fn(), status: vi.fn() }));
vi.mock('@/shared/lib/vault-folder/vault-index/tauri-vault-index', () => ({
  onVaultIndexUpdated: async () => () => undefined,
  searchVaultIndex: index.search,
  vaultIndexPreference: { use: () => 'on' },
  vaultIndexStatus: index.status,
}));
const revision = vi.hoisted(() => ({ state: { status: 'pending' } as OpenVaultRevisionState }));
vi.mock('@/features/vault-ontology', () => ({
  useOntologyInsight: () => ({ insight: null, error: null }),
  useOpenVaultRevisionState: () => revision.state,
}));
const vault = vi.hoisted(() => ({ handle: { name: 'vault' } }));
vi.mock('@/entities/vault-session', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useLocalVaultState: () => vault,
  useVaultSessionIdentityScope: () => 'folder',
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getTauriVaultRootPath: () => '/vault',
}));
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

import { DocsVaultUnifiedPalette } from './DocsVaultUnifiedPalette';

const READY: VaultIndexStatus = { state: 'ready', indexed: 2, total: 2, sizeBytes: 1, allBytes: 1, vaults: 1 };
const palette = en.vaultWidgets.palette;
const doc = (slug: string, title: string): VaultDoc => ({
  slug, path: `${slug}.md`, title, tags: [], frontmatter: {}, updatedAt: '2026-01-01T00:00:00.000Z', linksOut: [],
});
const docs = [doc('alpha', 'Alpha Doc'), doc('beta', 'Beta Doc')];
/** The word stands past the first paragraph, which is the document's summary and searched with its title. */
const FILES = { 'beta.md': 'Plants of the lake.\n\nThe quillwort grows in shallow water.' };

if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = vi.fn();

function open(initialQuery: string) {
  return render(
    <IntlProvider locale="en" messages={en}>
      <DocsVaultUnifiedPalette onClose={() => {}} docs={docs} recentSlugs={[]} pinnedSlugs={[]} commands={[]} tagCounts={[]}
        onDocSelect={() => {}} onTagSelect={() => {}} initialQuery={initialQuery} searchesFileText />
    </IntlProvider>,
  );
}

beforeEach(async () => {
  index.status.mockReset().mockResolvedValue(READY);
  index.search.mockReset();
  revision.state = await documentRowsThroughRust(api, docs, FILES);
});
afterEach(() => resetTauriApiMock(api));

describe('the documents palette while the text inside documents has not been searched', () => {
  it('does not say the word is nowhere until the index has answered, and then shows the note', async () => {
    let answer: (value: VaultIndexAnswer) => void = () => {};
    index.search.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    open('quillwort');
    await vi.waitFor(() => expect(index.search).toHaveBeenCalled());
    await vi.waitFor(() => expect(api.invoke).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByText(palette.noBodySearchTitle)).not.toBeInTheDocument();
    expect(screen.queryByText(palette.noBodySearchHint)).not.toBeInTheDocument();

    await act(async () => answer({ hits: [{ path: 'beta.md', rank: 0 }], status: READY }));
    expect(await screen.findByText('Beta Doc')).toBeInTheDocument();
  });

  it('does not say the word is nowhere after the search inside documents failed', async () => {
    index.search.mockRejectedValue(new Error('index refused'));
    open('quillwort');
    await vi.waitFor(() => expect(index.search).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByText(palette.noBodySearchTitle)).not.toBeInTheDocument();
    expect(screen.queryByText(palette.noBodySearchHint)).not.toBeInTheDocument();
    // Heard as it is read: without the second half the live region says there is nothing.
    expect(screen.getByRole('status')).toHaveTextContent(en.searchWidgets.reach.refused);
  });

  it('does not say the word is nowhere after the ranking itself failed', async () => {
    index.search.mockResolvedValue({ hits: [], status: READY });
    api.invoke.mockRejectedValue(new Error('ranking refused'));
    open('quillwort');
    await vi.waitFor(() => expect(index.search).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByText(palette.noBodySearchTitle)).not.toBeInTheDocument();
  });

  it('says it once every document was searched and held no match', async () => {
    index.search.mockResolvedValue({ hits: [], status: READY });
    open('zzz-no-match');
    expect(await screen.findByText(palette.noBodySearchTitle)).toBeInTheDocument();
    expect(screen.getByText(palette.noBodySearchHint)).toBeInTheDocument();
  });
});
