import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import type { VaultDoc } from '@/entities/docs-vault';
import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';

const dates = vi.hoisted(() => ({ index: new Map<string, string>(), reading: false }));
vi.mock('@/features/vault-ontology', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/vault-ontology')>()),
  useVaultDocDates: () => dates,
}));
vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

const { DocumentTop, offMapReason } = await import('./DocumentTop');

const onOpenProperties = vi.fn();
const onChooseKind = vi.fn();
const onOpenHolder = vi.fn();
const top = (frontmatter: VaultDoc['frontmatter'], more: Partial<Parameters<typeof DocumentTop>[0]> = {}) => (
  <IntlProvider locale="en" messages={en}>
    <FixedLocalVault vault={{ manifest: null }}>
      <DocumentTop
        doc={{ slug: 'capabilities/a', path: 'capabilities/a.md', title: 'A', tags: [], linksOut: [], updatedAt: '2026-12-22T12:00:00.000Z', frontmatter }}
        title="Payment" projects={[]} place={{ kind: 'capability', holder: { kind: 'domain', name: 'Orders', slug: 'domains/orders' } }} onOpenHolder={onOpenHolder} propertyCount={8} onOpenProperties={onOpenProperties} wayBackIsMap={false} {...more}
      />
    </FixedLocalVault>
  </IntlProvider>
);

beforeEach(() => {
  dates.index = new Map();
  dates.reading = false;
  vi.clearAllMocks();
});

it('names the document once, with its whole path at hand, and opens its properties', () => {
  render(top({ kind: 'capability' }));
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Payment');
  expect(screen.getByTestId('docs-editor-path')).toHaveAttribute('title', 'capabilities/a.md');
  fireEvent.click(screen.getByRole('button', { name: '8 properties' }));
  expect(onOpenProperties).toHaveBeenCalledOnce();
});

it('stands the document under what holds it, and gives a document off the map no place', () => {
  const { rerender } = render(top({ kind: 'capability' }));
  fireEvent.click(screen.getByRole('button', { name: 'Domain: Orders' }));
  expect(onOpenHolder).toHaveBeenCalledWith('domains/orders');
  expect(screen.getByTestId('docs-place')).toHaveAttribute('data-holder', 'domain');
  rerender(top({ kind: 'capability' }, { place: { kind: 'capability', holder: { kind: 'domain', name: 'orders', slug: null } } }));
  expect(screen.getByText('orders'), 'a name without a document is not a press').toBe(screen.getByTestId('doc-holder'));
  expect(screen.queryByRole('button', { name: /orders/i })).not.toBeInTheDocument();
  rerender(top({ kind: 'capability' }, { place: { kind: 'project', holder: null } }));
  expect(screen.queryByTestId('doc-holder')).not.toBeInTheDocument();
  expect(screen.getByTestId('docs-place')).not.toHaveAttribute('data-holder');
  rerender(top({ kind: 'document' }, { place: { kind: null, holder: null } }));
  expect(screen.queryByTestId('docs-place')).not.toBeInTheDocument();
});

it('shows the day Git gives the document, no day while Git is asked, and the file\'s own day without Git', () => {
  dates.reading = true;
  const { rerender } = render(top({ kind: 'capability' }));
  expect(screen.queryByTestId('doc-record-time')).not.toBeInTheDocument();
  dates.reading = false;
  dates.index = new Map([['capabilities/a', '2026-03-04T12:00:00.000Z']]);
  rerender(top({ kind: 'capability' }));
  expect(screen.getByTestId('doc-record-time')).toHaveTextContent('Mar 4, 2026');
  dates.index = new Map();
  rerender(top({ kind: 'capability' }));
  expect(screen.getByTestId('doc-record-time')).toHaveTextContent('Dec 22, 2026');
});

it('offers the map only when the way back does not already lead there', () => {
  const { rerender } = render(top({ kind: 'capability' }));
  expect(screen.getByTestId('doc-map-open')).toBeInTheDocument();
  rerender(top({ kind: 'capability' }, { wayBackIsMap: true }));
  expect(screen.queryByTestId('doc-map-open')).not.toBeInTheDocument();
});

it('offers a kind only to a document without one, and only where the folder takes a write', () => {
  const { rerender } = render(top({ title: 'Trip' }, { onChooseKind }));
  expect(screen.getByTestId('doc-map-evidence')).toHaveTextContent('Not on the map');
  fireEvent.click(screen.getByRole('button', { name: 'Choose a kind' }));
  expect(onChooseKind).toHaveBeenCalledOnce();
  rerender(top({ title: 'Trip' }));
  expect(screen.queryByRole('button', { name: 'Choose a kind' })).not.toBeInTheDocument();
  rerender(top({ kind: 'document' }, { onChooseKind }));
  expect(screen.queryByRole('button', { name: 'Choose a kind' })).not.toBeInTheDocument();
});

it('asks an automation for no kind: one would make a map of its folder', () => {
  const automation: VaultDoc = { slug: 'automations/weekly-note', path: 'automations/weekly-note.md', title: 'Weekly note', tags: [], linksOut: [], updatedAt: '2026-12-22T12:00:00.000Z', frontmatter: { title: 'Weekly note' } };
  expect(offMapReason(automation, [])).toBe('automation');
});
