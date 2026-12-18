import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';
import koMessages from '../../../../messages/ko.json';
import type { VaultDoc, VaultTreeNode } from '@/entities/docs-vault';
import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import { DocsVaultTree, type DocsTreeSearch } from './DocsVaultTree';

/** With no folder held, so the rows stand in the order the tree lists them. */
const rtlRender = (ui: ReactElement) => render(<FixedLocalVault vault={{}}>{ui}</FixedLocalVault>);

const tree: VaultTreeNode = {
  name: 'root',
  path: '',
  type: 'dir',
  children: [
    {
      name: 'README',
      path: 'README.md',
      type: 'doc',
      slug: 'README',
      title: 'README',
    },
    {
      name: 'archive',
      path: 'archive',
      type: 'dir',
      children: [
        {
          name: 'old-note',
          path: 'archive/old-note.md',
          type: 'doc',
          slug: 'archive/old-note',
          title: 'Old Note',
        },
      ],
    },
  ],
};

function renderTree({
  selectedSlug = 'README',
  activeTagSlugs,
  search,
  visibleDocSlugs,
  docsBySlug,
}: {
  selectedSlug?: string | null;
  activeTagSlugs?: Set<string>;
  search?: DocsTreeSearch;
  visibleDocSlugs?: Set<string>;
  docsBySlug?: Map<string, VaultDoc>;
} = {}) {
  const onSelect = vi.fn();
  const view = rtlRender(
    <IntlProvider locale="ko" messages={koMessages}>
      <DocsVaultTree
        tree={tree}
        selectedSlug={selectedSlug}
        onSelect={onSelect}
        search={search}
        activeTag={activeTagSlugs ? 'archive' : null}
        activeTagSlugs={activeTagSlugs}
        visibleDocSlugs={visibleDocSlugs}
        docsBySlug={docsBySlug}
      />
    </IntlProvider>,
  );
  return { ...view, onSelect };
}

describe('DocsVaultTree', () => {
  it('starts unrelated folders closed so large worktrees show top-level structure first', () => {
    renderTree({ selectedSlug: 'README' });

    expect(screen.getByRole('button', { name: /archive/i })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.queryByRole('button', { name: 'Old Note' })).not.toBeInTheDocument();
  });

  it('opens the folder path that contains the selected source record', () => {
    renderTree({ selectedSlug: 'archive/old-note' });

    expect(screen.getByRole('button', { name: /archive/i })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Old Note' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('keeps tag-filtered matches discoverable even inside closed folders', () => {
    renderTree({ selectedSlug: 'README', activeTagSlugs: new Set(['archive/old-note']) });

    expect(screen.getByRole('button', { name: /archive/i })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.getByRole('button', { name: 'Old Note' })).toBeInTheDocument();
  });

  it('keeps the documents the answered search kept and opens the folders that lead to them', () => {
    const docsBySlug = new Map<string, VaultDoc>(
      [
        ['README', 'README', 'README.md'],
        ['archive/old-note', 'Old Note', 'archive/old-note.md'],
      ].map(([slug, title, path]) => [slug, { slug, path, title, tags: [], frontmatter: {}, updatedAt: '', linksOut: [] }]),
    );
    renderTree({ selectedSlug: 'README', search: { query: 'old', keptSlugs: new Set(['archive/old-note']) }, docsBySlug });

    expect(screen.queryByRole('button', { name: 'README' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /archive/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Old Note' })).toBeInTheDocument();
    expect(screen.getByRole('navigation')).toHaveAttribute('data-answered-query', 'old');
  });

  it('keeps a row with no manifest document by its own name or path against the answered query', () => {
    renderTree({ selectedSlug: 'README', search: { query: 'old-note', keptSlugs: new Set() } });

    expect(screen.queryByRole('button', { name: 'README' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Old Note' })).toBeInTheDocument();
  });

  it('selects a visible source record', () => {
    const { onSelect } = renderTree({ selectedSlug: 'archive/old-note' });

    fireEvent.click(screen.getByRole('button', { name: 'Old Note' }));

    expect(onSelect).toHaveBeenCalledWith('archive/old-note');
  });

  it('hides records outside the active document collection', () => {
    renderTree({ selectedSlug: 'README', visibleDocSlugs: new Set(['README']) });

    expect(screen.getByRole('button', { name: 'README' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /archive/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Old Note' })).not.toBeInTheDocument();
  });

  it('engraves the descendant doc count on directory rows', () => {
    renderTree({ selectedSlug: 'README' });

    // "archive/" contains exactly one doc (old-note).
    expect(screen.getByRole('button', { name: /archive/i })).toHaveTextContent('1');
  });

  it('engraves only documents inside the active scope', () => {
    const scopedTree: VaultTreeNode = {
      ...tree,
      children: [
        {
          name: 'archive',
          path: 'archive',
          type: 'dir',
          children: [
            { name: 'kept', path: 'archive/kept.md', type: 'doc', slug: 'archive/kept', title: 'Kept' },
            { name: 'hidden', path: 'archive/hidden.md', type: 'doc', slug: 'archive/hidden', title: 'Hidden' },
          ],
        },
      ],
    };
    rtlRender(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocsVaultTree
          tree={scopedTree}
          selectedSlug="archive/kept"
          onSelect={vi.fn()}
          visibleDocSlugs={new Set(['archive/kept'])}
        />
      </IntlProvider>,
    );

    expect(screen.getByRole('button', { name: /archive/i })).toHaveTextContent('1');
    expect(screen.queryByRole('button', { name: 'Hidden' })).not.toBeInTheDocument();
  });

  it('renders a kind glyph for docs with an ontology frontmatter kind', () => {
    const docsBySlug = new Map([
      [
        'README',
        {
          slug: 'README',
          path: 'README.md',
          title: 'README',
          tags: [],
          frontmatter: { kind: 'capability' },
          updatedAt: '',
          linksOut: [],
        },
      ],
    ]);
    rtlRender(
      <IntlProvider locale="ko" messages={koMessages}>
        <DocsVaultTree
          tree={tree}
          selectedSlug="README"
          onSelect={vi.fn()}
          docsBySlug={docsBySlug as never}
        />
      </IntlProvider>,
    );

    const readmeButton = screen.getByRole('button', { name: 'README' });
    expect(readmeButton.querySelector('[data-kind-glyph="capability"]')).not.toBeNull();
  });
});
