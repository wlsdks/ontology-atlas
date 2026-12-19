import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render as rtlRender, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import koMessages from '../../../../messages/ko.json';
import type { VaultDoc } from '@/entities/docs-vault';
import type { OpenVaultRevisionState } from '@/features/vault-ontology';
import type { VaultIndexStatus } from '@/shared/lib/vault-folder/vault-index/tauri-vault-index';
import { resetTauriApiMock } from '@/tests/helpers/tauri-invoke-calls';
import type { TextSearchHits } from '../lib/use-vault-text-search';

const tauriApiMock = vi.hoisted(() => ({ runtimeAvailable: false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: tauriApiMock.invoke,
  isTauri: () => tauriApiMock.runtimeAvailable,
}));

const textSearch = vi.hoisted(() => ({
  hits: undefined as TextSearchHits | undefined,
  status: null as VaultIndexStatus | null,
  revisionState: { status: 'pending' } as OpenVaultRevisionState,
}));

vi.mock('../lib/use-vault-text-search', () => ({
  useVaultTextSearch: () => ({
    hits: textSearch.hits,
    status: textSearch.status,
    text: textSearch.status ? { kind: 'answered', index: textSearch.status.state } : { kind: 'not-asked' },
    askAgain: () => {},
  }),
}));
vi.mock('@/features/vault-ontology', () => ({
  useOntologyInsight: () => ({ insight: null, error: null }),
  useOpenVaultRevisionState: () => textSearch.revisionState,
}));
vi.mock('@/entities/vault-session', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useVaultSessionIdentityScope: () => 'folder',
}));

import { DocsVaultUnifiedPalette } from './DocsVaultUnifiedPalette';
import { documentRowsThroughRust } from '@/tests/helpers/document-rows-through-rust';

function indexStatus(state: VaultIndexStatus['state'], indexed = 0, total = 0): VaultIndexStatus {
  return { state, indexed, total, sizeBytes: 0, allBytes: 0, vaults: 0 };
}

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));

if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = vi.fn();
}

function render(ui: React.ReactElement) {
  return rtlRender(
    <IntlProvider locale="ko" messages={koMessages}>
      {ui}
    </IntlProvider>,
  );
}

function doc(slug: string, title: string): VaultDoc {
  return {
    slug,
    path: `${slug}.md`,
    title,
    tags: [],
    frontmatter: {},
    updatedAt: '2026-01-01T00:00:00.000Z',
    linksOut: [],
  };
}

const docs = [doc('alpha', 'Alpha Doc'), doc('beta', 'Beta Doc')];
/** The files Rust reads for the index's hits, by path. */
const FILES = {
  'alpha.md': 'alpha appears in body too',
  'beta.md': 'Intro paragraph.\n\nThe deterministic compile flow is described here in detail.',
};

beforeEach(async () => {
  textSearch.revisionState = await documentRowsThroughRust(tauriApiMock, docs, FILES);
});
afterEach(() => resetTauriApiMock(tauriApiMock));

function renderPalette({
  initialQuery = '',
  hitPaths,
  status = null,
  onDocSelect = () => {},
}: {
  initialQuery?: string;
  hitPaths?: string[];
  status?: VaultIndexStatus | null;
  onDocSelect?: (slug: string, query?: string) => void;
} = {}) {
  textSearch.hits = hitPaths ? { rootPath: '/vault', paths: hitPaths } : undefined;
  textSearch.status = status;
  return render(
    <DocsVaultUnifiedPalette
      onClose={() => {}}
      docs={docs}
      recentSlugs={[]}
      pinnedSlugs={[]}
      commands={[]}
      tagCounts={[]}
      onDocSelect={onDocSelect}
      onTagSelect={() => {}}
      initialQuery={initialQuery}
    />,
  );
}

describe('DocsVaultUnifiedPalette body search results', () => {
  it('shows body-only matches with a snippet', async () => {
    renderPalette({ initialQuery: 'deterministic', hitPaths: ['beta.md'] });
    // The result row itself (the title has no match).
    expect(await screen.findByText('Beta Doc')).toBeInTheDocument();
    // Snippet: the match is highlighted with <mark>.
    const marks = document.querySelectorAll('mark');
    const markTexts = Array.from(marks).map((m) => m.textContent);
    expect(markTexts).toContain('deterministic');
    // Snippet context is shown.
    expect(
      screen.getByText(/compile flow is described/),
    ).toBeInTheDocument();
  });

  it('passes the query to onDocSelect when a body hit is clicked', async () => {
    const onDocSelect = vi.fn();
    renderPalette({ initialQuery: 'deterministic', hitPaths: ['beta.md'], onDocSelect });
    (await screen.findByText('Beta Doc')).closest('a')!.click();
    expect(onDocSelect).toHaveBeenCalledWith('beta', 'deterministic');
  });

  // The Enter path must pass the query like the mouse path.
  it('passes the query to onDocSelect when a body hit is chosen with Enter', async () => {
    const onDocSelect = vi.fn();
    renderPalette({ initialQuery: 'deterministic', hitPaths: ['beta.md'], onDocSelect });
    await screen.findByText('Beta Doc');
    const input = screen.getByRole('combobox');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onDocSelect).toHaveBeenCalledWith('beta', 'deterministic');
  });

  it('says every document was searched only when the index is ready', async () => {
    const palette = koMessages.vaultWidgets.palette;
    const { unmount } = renderPalette({ initialQuery: 'zzz-no-match', status: indexStatus('ready', 2, 2) });
    expect(await screen.findByText(palette.noBodySearchHint)).toBeInTheDocument();
    unmount();
    renderPalette({ initialQuery: 'zzz-no-match' });
    expect(await screen.findByText(palette.noTitleSearchHint)).toBeInTheDocument();
  });

  it('counts the build up in a status line and names why search covers titles only', () => {
    const lines = koMessages.vaultWidgets.palette.indexStatus;
    const { unmount } = renderPalette({ initialQuery: 'alpha', status: indexStatus('building', 12_400, 50_000) });
    const line = screen.getByTestId('docs-palette-index-status');
    expect(line).toHaveAttribute('data-state', 'building');
    expect(line.textContent).toMatch(/12,400/);
    expect(line.textContent).toMatch(/50,000/);
    unmount();
    renderPalette({ initialQuery: 'alpha', status: indexStatus('off') });
    expect(screen.getByText(lines.off)).toBeInTheDocument();
  });

  it('says when the index covers only part of the folder, and when the folder could not be read', async () => {
    const palette = koMessages.vaultWidgets.palette;
    const { unmount } = renderPalette({ initialQuery: 'zzz-no-match', status: indexStatus('partial', 100_000, 100_000) });
    const line = screen.getByTestId('docs-palette-index-status');
    expect(line).toHaveAttribute('data-state', 'partial');
    expect(line.textContent).toMatch(/100,000/);
    expect(await screen.findByText(palette.noPartialSearchHint)).toBeInTheDocument();
    expect(screen.queryByText(palette.noBodySearchHint)).not.toBeInTheDocument();
    unmount();
    renderPalette({ initialQuery: 'zzz-no-match', status: indexStatus('unreadable') });
    expect(screen.getByText(palette.indexStatus.unreadable)).toBeInTheDocument();
    expect(await screen.findByText(palette.noTitleSearchHint)).toBeInTheDocument();
  });

  it('shows no status line once the index is ready, or on the web', () => {
    const { unmount } = renderPalette({ initialQuery: 'alpha', status: indexStatus('ready', 2, 2) });
    expect(screen.queryByTestId('docs-palette-index-status')).not.toBeInTheDocument();
    unmount();
    renderPalette({ initialQuery: 'alpha' });
    expect(screen.queryByTestId('docs-palette-index-status')).not.toBeInTheDocument();
  });

  it('does not repeat a snippet on title-match rows', async () => {
    renderPalette({ initialQuery: 'alpha', hitPaths: ['alpha.md'] });
    await screen.findByText('Alpha');
    expect(screen.queryByText(/appears in body too/)).not.toBeInTheDocument();
  });
});

describe('DocsVaultUnifiedPalette — command keywords', () => {
  function renderWithCommands(initialQuery: string, onRun: () => void) {
    return render(
      <DocsVaultUnifiedPalette
        onClose={() => {}}
        docs={[doc('alpha', 'Alpha Doc')]}
        recentSlugs={[]}
        pinnedSlugs={[]}
        commands={[
          { id: 'rename', label: 'Rename this doc', keywords: 'change name move', icon: '✎', onRun },
          { id: 'print', label: 'Print', icon: '⎙', onRun: () => {} },
        ]}
        tagCounts={[]}
        onDocSelect={() => {}}
        onTagSelect={() => {}}
        initialQuery={initialQuery}
      />,
    );
  }

  it('finds a command by a keyword its label does not contain, in mixed mode', () => {
    const onRun = vi.fn();
    renderWithCommands('change name', onRun);
    expect(screen.getByText('Rename this doc')).toBeInTheDocument();
    expect(screen.queryByText('Print')).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    expect(onRun).toHaveBeenCalledTimes(1);
  });

  it('finds it by keyword in command mode too', () => {
    renderWithCommands('>move', () => {});
    expect(screen.getByText('Rename this doc')).toBeInTheDocument();
    expect(screen.queryByText('Print')).not.toBeInTheDocument();
  });

  it('keeps matching on the label', () => {
    renderWithCommands('>print', () => {});
    expect(screen.getByText('Print')).toBeInTheDocument();
    expect(screen.queryByText('Rename this doc')).not.toBeInTheDocument();
  });
});
