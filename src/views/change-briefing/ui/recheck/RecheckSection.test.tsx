import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';
import en from '../../../../../messages/en.json';
import ko from '../../../../../messages/ko.json';

vi.mock('@/shared/ui/routing/link', () => ({
  Link: ({ to, search, children, ...rest }: { to: string; search?: Record<string, string>; children: ReactNode }) => <a href={`${to}?${new URLSearchParams(search)}`} {...rest}>{children}</a>,
}));
import { buildRecheck } from '../../model/recheck';
import { RecheckSection } from './RecheckSection';

const nodes = [
  { id: 'capability:refund', title: 'Refund', kind: 'capability', projectIds: [], evidenceIds: ['capabilities/refund'] },
  { id: 'capability:closure', title: 'Account closure', kind: 'capability', projectIds: [], evidenceIds: ['capabilities/account-closure'] },
] as never;
const sample = buildRecheck({
  nodes,
  reviewRows: [
    { slug: 'capabilities/account-closure', title: 'Account closure', reason: 'raised', note: 'How long do records stay?' },
    { slug: 'capabilities/refund', title: 'Refund', reason: 'changed-since-review', reviewedBy: 'dana' },
  ],
  stalePaths: new Map(),
});

const view = (props: Parameters<typeof RecheckSection>[0], locale: 'en' | 'ko' = 'en') => (
  <IntlProvider locale={locale} messages={locale === 'ko' ? ko : en}>
    <RecheckSection {...props} />
  </IntlProvider>
);

describe('To recheck in Changes', () => {
  it('lists the sample in two groups, Needs a decision 1 and Changed after review 1, each row with its document and its place on the map', () => {
    render(view({ recheck: sample, availability: 'measured', reading: false }));
    const section = screen.getByTestId('recheck-section');
    expect(section).toHaveAttribute('data-recheck-total', '2');
    expect(within(section).getByRole('heading', { level: 2 })).toHaveTextContent('To recheck2');
    const groups = screen.getAllByTestId('recheck-group');
    expect(groups.map((group) => within(group).getByRole('heading', { level: 3 }).textContent)).toEqual(['Needs a decision · 1', 'Changed after review · 1']);
    const raised = within(groups[0]).getByTestId('recheck-row');
    expect(raised).toHaveTextContent('How long do records stay?');
    expect(within(raised).getByRole('link', { name: 'Open the document of Account closure' }).getAttribute('href')).toContain('slug=capabilities%2Faccount-closure');
    expect(within(raised).getByRole('link', { name: 'Show Account closure on the map' }).getAttribute('href')).toContain('capability%3Aclosure');
    expect(within(groups[1]).getByTestId('recheck-row')).toHaveTextContent('dana confirmed it, and it changed afterwards');
  });

  it('says the code was not compared yet instead of claiming nothing changed', () => {
    render(view({ recheck: buildRecheck({ nodes, reviewRows: [], stalePaths: new Map() }), availability: 'no-paths', reading: false }, 'ko'));
    expect(screen.getByTestId('recheck-unmeasured')).toHaveTextContent('아직 코드와 대조하지 않았어요');
    expect(screen.queryByTestId('recheck-empty')).not.toBeInTheDocument();
  });

  it('says nothing is due only once the code was compared and the review read', () => {
    const none = buildRecheck({ nodes, reviewRows: [], stalePaths: new Map() });
    const { rerender } = render(view({ recheck: none, availability: 'measured', reading: true }));
    expect(screen.queryByTestId('recheck-empty')).not.toBeInTheDocument();
    rerender(view({ recheck: none, availability: 'measured', reading: false }));
    expect(screen.getByTestId('recheck-empty')).toHaveTextContent('Nothing to recheck.');
  });
});
