import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';
import en from '../../../../messages/en.json';
import type { VaultDoc } from '@/entities/docs-vault';
import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import { DocMetaBar } from './DocMetaBar';

vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

function bar(frontmatter: VaultDoc['frontmatter'], onChooseKind?: () => void) {
  const doc: VaultDoc = { slug: 'notes/trip', path: 'notes/trip.md', title: 'Trip', tags: [], linksOut: [], updatedAt: '2026-06-05T12:00:00.000Z', frontmatter };
  render(
    <IntlProvider locale="en" messages={en}>
      <FixedLocalVault vault={{ manifest: null }}><DocMetaBar projects={[]} doc={doc} {...(onChooseKind ? { onChooseKind } : {})} /></FixedLocalVault>
    </IntlProvider>,
  );
  return screen.getByTestId('doc-map-evidence');
}

it('says why a note without a kind is not on the map, and offers to choose one', () => {
  const onChooseKind = vi.fn();
  expect(bar({ title: 'Trip' }, onChooseKind)).toHaveTextContent('This document has no kind, so it is not on the map. Choose one to add it.');
  fireEvent.click(screen.getByRole('button', { name: 'Choose a kind' }));
  expect(onChooseKind).toHaveBeenCalledOnce();
});

it('promises nothing where the folder takes no write, or where the map never draws the kind', () => {
  expect(bar({ title: 'Trip' })).toHaveTextContent(/^This document has no kind, so it is not on the map\.$/);
  expect(screen.queryByRole('button', { name: 'Choose a kind' })).not.toBeInTheDocument();
});

it('does not ask a document that has its kind for one', () => {
  bar({ kind: 'document' }, vi.fn());
  expect(screen.getByText('The map does not draw this kind of document.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Choose a kind' })).not.toBeInTheDocument();
});
