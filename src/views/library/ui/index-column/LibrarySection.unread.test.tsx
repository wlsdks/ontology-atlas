import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider, useTranslations } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import type { LibraryWikiPage } from '@/entities/docs-vault';
import { writeLibraryIndexQuery } from '@/shared/lib/preferences/library-preferences';
import type { VaultIndexAnswer, VaultIndexState, VaultIndexStatus } from '@/shared/lib/vault-folder/vault-index/tauri-vault-index';
import { libraryModel, sourceRow } from '@/tests/helpers/library-model-literal';
import { LibrarySection } from './LibrarySection';

/** The wiki's search over the real index hook: what the sentence under the field claims when the text was not searched. */

const index = vi.hoisted(() => ({ search: vi.fn(), status: vi.fn() }));
vi.mock('@/shared/lib/preferences/vault-index-preference', () => ({ vaultIndexPreference: { use: () => 'on' } }));
vi.mock('@/shared/lib/vault-folder/vault-index/tauri-vault-index', () => ({
  onVaultIndexUpdated: async () => () => undefined,
  searchVaultIndex: index.search,
  vaultIndexStatus: index.status,
}));
const client = vi.hoisted(() => ({ search: vi.fn() }));
vi.mock('@/shared/lib/library/source-text-client', () => ({ searchSourceUnits: client.search, closeSourceSearch: async () => {} }));

const statusOf = (state: VaultIndexState): VaultIndexStatus => ({ state, indexed: 0, total: 2, sizeBytes: 0, allBytes: 0, vaults: 0 });
const PAGES = [{ slug: 'wiki/plants', title: 'Plants', summary: 'What grows here', tags: [] }] as unknown as LibraryWikiPage[];
const NOTHING = en.library.search.nothing.replace('{needle}', 'quillwort');

const onAskInside = vi.fn();

function Harness({ segment, sources }: { segment: 'wiki' | 'sources'; sources: string[] }) {
  const t = useTranslations('library');
  return (
    <LibrarySection
      log={{ open: false, onOpen: () => {} }} model={libraryModel({ sources: sources.map((path) => sourceRow(path)), wikiPages: PAGES })}
      selectedSlug={null} selectedSourcePath={null} onSelect={() => {}} onOpenSource={() => {}} vaultScope="folder-a" vaultRootPath="/folder-a"
      onAddFiles={() => {}} onFindDocuments={() => {}} onImportFromService={() => {}} segment={segment} onSegmentChange={() => {}} onAskInside={onAskInside} busy={false} t={t} />
  );
}

async function typeWord({ segment = 'wiki', sources = [] }: { segment?: 'wiki' | 'sources'; sources?: string[] } = {}) {
  render(<IntlProvider locale="en" messages={en} timeZone="UTC"><Harness segment={segment} sources={sources} /></IntlProvider>);
  fireEvent.change(screen.getByTestId('library-search'), { target: { value: 'quillwort' } });
  await vi.waitFor(() => expect(index.search).toHaveBeenCalled());
  await act(async () => {});
}

beforeEach(() => {
  writeLibraryIndexQuery('', '');
  index.search.mockReset().mockImplementation(async (): Promise<VaultIndexAnswer> => ({ hits: [], status: statusOf('ready') }));
  index.status.mockReset().mockResolvedValue(statusOf('ready'));
  client.search.mockReset().mockResolvedValue({ hits: [], capped: false, unread: [] });
});

describe('a question typed where names are found', () => {
  it.each(['wiki', 'sources'] as const)('is offered to the documents themselves in %s, as typed', async (segment) => {
    onAskInside.mockClear();
    render(<IntlProvider locale="en" messages={en} timeZone="UTC"><Harness segment={segment} sources={['sources/plan.md']} /></IntlProvider>);
    fireEvent.change(screen.getByTestId('library-search'), { target: { value: 'How many days for a Refund? ' } });
    fireEvent.click(await screen.findByTestId('library-search-inside'));
    expect(onAskInside).toHaveBeenCalledWith('How many days for a Refund?');
  });
});

describe('the wiki search when the text was not searched', () => {
  it.each(['off', 'absent', 'building', 'unavailable', 'unreadable', 'paused'] as const)(
    'does not say nothing matches in the pages while the search index is %s', async (state) => {
      index.status.mockResolvedValue(statusOf(state));
      index.search.mockResolvedValue({ hits: [], status: statusOf(state) });
      await typeWord();
      expect(screen.queryByText(NOTHING)).not.toBeInTheDocument();
    });

  it('does not say it while the index has not answered, nor after it refused', async () => {
    let refuse: (error: Error) => void = () => {};
    index.search.mockImplementation(() => new Promise((_resolve, reject) => { refuse = reject; }));
    await typeWord();
    expect(screen.queryByText(NOTHING)).not.toBeInTheDocument();
    await act(async () => refuse(new Error('refused')));
    expect(screen.queryByText(NOTHING)).not.toBeInTheDocument();
  });

  it('does not say it when the reading of the other sources was refused', async () => {
    client.search.mockRejectedValue(new Error('source-search-refused'));
    await typeWord({ segment: 'sources', sources: ['sources/plan.pdf'] });
    expect(screen.queryByText(NOTHING)).not.toBeInTheDocument();
  });

  it('does not say it when one source could not be read, and says how many were not', async () => {
    client.search.mockResolvedValue({ hits: [], capped: false, unread: [1] });
    await typeWord({ segment: 'sources', sources: ['sources/plan.pdf', 'sources/torn.pdf'] });
    expect(await screen.findByTestId('library-search-unread')).toHaveTextContent('1 source could not be read');
    expect(screen.queryByText(NOTHING)).not.toBeInTheDocument();
  });

  it('says it once the pages and the sources were searched and hold no match', async () => {
    await typeWord({ sources: ['sources/plan.pdf'] });
    expect(await screen.findByText(NOTHING)).toBeInTheDocument();
  });
});

describe('a search that has not read every source', () => {
  it('counts no match and points to no other list while files are still being read', async () => {
    client.search.mockImplementation(() => new Promise(() => {}));
    await typeWord({ segment: 'wiki', sources: ['sources/plan.pdf'] });
    expect(screen.getByTestId('library-search-matches')).toHaveAttribute('data-phase', 'reading');
    expect(screen.getByTestId('library-search-matches')).toHaveTextContent('');
    expect(screen.queryByTestId('library-search-other-half-note')).not.toBeInTheDocument();
  });

  it('says some sources were left out when the search stopped at its limit', async () => {
    client.search.mockResolvedValue({ hits: [], capped: true, unread: [] });
    await typeWord({ segment: 'sources', sources: ['sources/plan.pdf'] });
    expect(await screen.findByTestId('library-search-capped')).toBeInTheDocument();
  });
});
