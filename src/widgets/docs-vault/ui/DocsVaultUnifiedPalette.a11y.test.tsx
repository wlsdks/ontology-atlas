import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render as rtlRender, screen, within } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import koMessages from '../../../../messages/ko.json';
import type { VaultDoc } from '@/entities/docs-vault';
import type { OpenVaultRevisionState } from '@/features/vault-ontology';
import { resetTauriApiMock } from '@/tests/helpers/tauri-invoke-calls';

const tauriApiMock = vi.hoisted(() => ({ runtimeAvailable: false, invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: tauriApiMock.invoke,
  isTauri: () => tauriApiMock.runtimeAvailable,
}));
const rust = vi.hoisted(() => ({ revisionState: { status: 'pending' } as OpenVaultRevisionState }));
vi.mock('@/features/vault-ontology', () => ({
  useOntologyInsight: () => ({ insight: null, error: null }),
  useOpenVaultRevisionState: () => rust.revisionState,
}));
vi.mock('@/entities/vault-session', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useVaultSessionIdentityScope: () => 'folder',
}));
vi.mock('../lib/use-vault-text-search', () => ({
  useVaultTextSearch: () => ({ hits: undefined, status: null, text: { kind: 'not-asked' }, askAgain: () => {} }),
}));

import { DocsVaultUnifiedPalette } from './DocsVaultUnifiedPalette';
import { documentRowsThroughRust } from '@/tests/helpers/document-rows-through-rust';

// The router's Link needs a mounted router, so Link is a plain <a>.

vi.mock("@/shared/ui/routing/link", () => import("@/tests/helpers/address-link"));

// jsdom has no scrollIntoView; stubbed so the active-option scroll effect does not throw.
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

beforeEach(async () => {
  rust.revisionState = await documentRowsThroughRust(tauriApiMock, docs);
});
afterEach(() => resetTauriApiMock(tauriApiMock));

function renderPalette(initialQuery = '') {
  return render(
    <DocsVaultUnifiedPalette
      onClose={() => {}}
      docs={docs}
      // So the 'Recent' section produces 2 options in empty-query mode — securing listbox options.
      recentSlugs={['alpha', 'beta']}
      pinnedSlugs={[]}
      commands={[]}
      tagCounts={[]}
      onDocSelect={() => {}}
      onTagSelect={() => {}}
      initialQuery={initialQuery}
    />,
  );
}

/** WAI-ARIA combobox: the input points at the active option through aria-activedescendant. */
describe('DocsVaultUnifiedPalette — combobox a11y', () => {
  it('links the combobox input to the listbox through aria-controls', () => {
    renderPalette();
    const input = screen.getByRole('combobox');
    expect(input).toHaveAttribute('aria-expanded', 'true');
    const controls = input.getAttribute('aria-controls');
    expect(controls).toBeTruthy();
    expect(document.getElementById(controls!)).toHaveAttribute('role', 'listbox');
  });

  it('points aria-activedescendant at the active option and updates it with arrow keys', () => {
    renderPalette();
    const input = screen.getByRole('combobox');

    const first = input.getAttribute('aria-activedescendant');
    expect(first).toBeTruthy();
    // The element with that id really is role=option and is selected.
    const firstOption = document.getElementById(first!);
    expect(firstOption).toHaveAttribute('role', 'option');
    expect(firstOption).toHaveAttribute('aria-selected', 'true');

    // ArrowDown → activedescendant moves to the next option.
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    const second = input.getAttribute('aria-activedescendant');
    expect(second).toBeTruthy();
    expect(second).not.toBe(first);
    expect(document.getElementById(second!)).toHaveAttribute('aria-selected', 'true');
  });

  it('clears aria-activedescendant when there are no results', () => {
    renderPalette('zzz-definitely-no-match-query');
    const input = screen.getByRole('combobox');
    expect(input).not.toHaveAttribute('aria-activedescendant');
  });

  // A polite live region announces the result count, which aria-activedescendant cannot convey.
  it('announces the result count in a live region when there is a query', async () => {
    renderPalette('alpha');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/결과 1개/));
  });

  it('announces no results in a live region for a query with zero results', async () => {
    renderPalette('zzz-definitely-no-match-query');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('일치하는 항목이 없어요'));
  });

  it('does not announce for an empty query on first open', () => {
    renderPalette('');
    expect(screen.getByRole('status').textContent).toBe('');
  });
});

describe('DocsVaultUnifiedPalette — where the caret goes', () => {
  it('takes focus with the caret after the prefix in the commit that opens it', () => {
    renderPalette('>');
    const input = screen.getByRole('combobox');
    expect(input).toHaveFocus();
    expect((input as HTMLInputElement).selectionStart).toBe(1);
  });

  it('puts the caret back in the field, after the new query, when a command opens another list', () => {
    render(
      <DocsVaultUnifiedPalette
        onClose={() => {}}
        docs={docs}
        recentSlugs={[]}
        pinnedSlugs={[]}
        commands={[{ id: 'tags', label: 'Browse tags', icon: '#', opens: '#' }]}
        tagCounts={[]}
        onDocSelect={() => {}}
        onTagSelect={() => {}}
        initialQuery=">"
      />,
    );
    const input = screen.getByRole('combobox') as HTMLInputElement;
    input.blur();
    fireEvent.click(within(screen.getByRole('option', { name: /Browse tags/ })).getByRole('button'));
    expect(input).toHaveValue('#');
    expect(input).toHaveFocus();
    expect(input.selectionStart).toBe(1);
  });
});
