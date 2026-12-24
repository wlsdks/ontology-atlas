import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, it, vi } from 'vitest';
import type { BriefingCommit } from '@/shared/lib/git/tauri-change-briefing';

vi.mock('use-intl', () => {
  const t = (key: string, values?: Record<string, unknown>) => values ? `${key} ${Object.values(values).join(' ')}` : key;
  t.has = (key: string) => key === 'kind.fix';
  return { useLocale: () => 'en', useTranslations: () => t };
});
vi.mock('@/shared/ui/routing/link', () => ({
  Link: ({ to, search, children, ...rest }: { to: string; search?: Record<string, string>; children: ReactNode }) => <a href={`${to}?${new URLSearchParams(search)}`} {...rest}>{children}</a>,
}));
import { buildChangeDigest } from '../../model/change-digest';
import { KindsLine } from './DigestGroups';
import { MapReach } from './MapReach';

let sequence = 0;
function commit(subject: string, paths: string[]): BriefingCommit {
  sequence += 1;
  return { hash: sequence.toString(16).padStart(40, '0'), subject, committedAt: `2026-12-09T09:${String(sequence).padStart(2, '0')}:00Z`, paths };
}

const concepts = new Map([['src/checkout/a.ts', [{ id: 'capabilities/checkout', reason: { kind: 'path' as const } }]]]);
const digest = buildChangeDigest([
  commit('fix(checkout): keep the total visible', ['src/checkout/a.ts']),
  commit('fix(checkout): round the tax', ['src/checkout/a.ts']),
  commit('chore: tidy the notes', ['notes.md']),
], concepts);

function draw(overrides: Partial<Parameters<typeof MapReach>[0]> = {}) {
  const props = { reach: digest.reach, conceptTitle: () => 'Checkout', conceptDomain: () => 'Order', formatTime: () => '09:00', onReveal: vi.fn(), onSeeAll: vi.fn(), ...overrides };
  render(<MapReach {...props} />);
  return props;
}

it('gives each touched concept its plain change titles and the two next steps', () => {
  draw();
  const card = screen.getByRole('heading', { name: 'Checkout' }).closest('li')!;
  expect(within(card).getByText('Order')).toBeVisible();
  expect(within(card).getByRole('button', { name: 'reach.change round the tax' })).toBeVisible();
  expect(within(card).queryByText(/fix\(checkout\)/)).toBeNull();
  expect(within(card).getByRole('link', { name: 'reach.showOnMapLabel Checkout' }).getAttribute('href')).toContain('/$locale/topology/');
  expect(within(card).getByRole('link', { name: 'reach.openDocumentLabel Checkout' }).getAttribute('href')).toBe('/$locale/docs/?slug=capabilities%2Fcheckout&via=review');
});

it('opens a listed change in the full list and sends the outside card to every change', () => {
  const props = draw();
  fireEvent.click(screen.getByRole('button', { name: 'reach.change keep the total visible' }));
  expect(props.onReveal).toHaveBeenCalledWith(digest.reach.concepts[0].changes[1].commit.hash);
  const outside = screen.getByRole('heading', { name: 'reach.offMap' }).closest('li')!;
  expect(within(outside).getByText('reach.count 1')).toBeVisible();
  fireEvent.click(within(outside).getByRole('button', { name: 'reach.seeAll' }));
  expect(props.onSeeAll).toHaveBeenCalledOnce();
});

it('says what a concept rests on when no path names the code, and marks a surer one\'s weaker change', () => {
  const near = { kind: 'near' as const, folder: 'src/pay' };
  const [first, second] = digest.reach.concepts[0].changes;
  const weak = { ...second, concepts: [{ id: 'cited', reason: near }] };
  const reach = { concepts: [{ id: 'near', reason: near, changes: [] }, { id: 'cited', reason: { kind: 'path' as const }, changes: [first, weak] }], documents: [], notLookedAt: [], offMap: [] };
  draw({ reach, conceptTitle: id => id });
  const card = (name: string) => within(screen.getByRole('heading', { name }).closest('li')!);
  expect(card('near').getByText('near src/pay')).toBeVisible();
  expect(card('cited').queryByTestId('mark-reason')).toBeNull();
  expect(card('cited').getAllByText('nearShort')).toHaveLength(1);
});

it('draws five concepts, then shows the rest on request', () => {
  const many = { concepts: Array.from({ length: 7 }, (_, index) => ({ id: `c${index}`, reason: { kind: 'path' as const }, changes: digest.reach.concepts[0].changes })), documents: [], notLookedAt: [], offMap: [] };
  draw({ reach: many, conceptTitle: id => id, conceptDomain: () => null });
  expect(screen.getAllByRole('link', { name: /^reach.showOnMapLabel/ })).toHaveLength(5);
  fireEvent.click(screen.getByRole('button', { name: 'reach.showMore 2' }));
  expect(screen.getAllByRole('link', { name: /^reach.showOnMapLabel/ })).toHaveLength(7);
});

it('names a known kind of work in plain words and keeps the written type as a tag; an unknown type stays as written', () => {
  render(<KindsLine kinds={{ kinds: [{ type: 'fix', count: 2 }, { type: 'design', count: 1 }], other: 1 }} counts={[2, 1, 1]} label="kinds" />);
  const fix = screen.getByRole('list', { name: 'kinds' }).querySelector('[data-digest-kind="fix"]')!;
  expect(fix.textContent).toBe('kind.fix 22fix');
  const design = screen.getByRole('list', { name: 'kinds' }).querySelector('[data-digest-kind="design"]')!;
  expect(design.textContent).toBe('design1');
  expect(screen.getByRole('list', { name: 'kinds' }).querySelector('[data-digest-kind="other"]')!.textContent).toBe('kind.other1');
});
