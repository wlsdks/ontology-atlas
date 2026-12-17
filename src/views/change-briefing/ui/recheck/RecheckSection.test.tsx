import { fireEvent, render, screen, within } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';
import en from '../../../../../messages/en.json';
import ko from '../../../../../messages/ko.json';

vi.mock('@/shared/ui/routing/link', () => ({
  Link: ({ to, search, children, ...rest }: { to: string; search?: Record<string, string>; children: ReactNode }) => <a href={`${to}?${new URLSearchParams(search)}`} {...rest}>{children}</a>,
}));
import type { MapCheckRecheck } from '@/features/library-rounds';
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
    render(view({ recheck: sample, availability: 'measured', reading: false, mapCheck: null }));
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
    render(view({ recheck: buildRecheck({ nodes, reviewRows: [], stalePaths: new Map() }), availability: 'no-paths', reading: false, mapCheck: null }, 'ko'));
    expect(screen.getByTestId('recheck-unmeasured')).toHaveTextContent('아직 코드와 대조하지 않았어요');
    expect(screen.queryByTestId('recheck-empty')).not.toBeInTheDocument();
  });

  it('says nothing is due only once the code was compared and the review read', () => {
    const none = buildRecheck({ nodes, reviewRows: [], stalePaths: new Map() });
    const { rerender } = render(view({ recheck: none, availability: 'measured', reading: true, mapCheck: null }));
    expect(screen.queryByTestId('recheck-empty')).not.toBeInTheDocument();
    rerender(view({ recheck: none, availability: 'measured', reading: false, mapCheck: null }));
    expect(screen.getByTestId('recheck-empty')).toHaveTextContent('Nothing to recheck.');
  });

  const withCheck = (found: MapCheckRecheck, scheduleId: string | null = null, locale: 'en' | 'ko' = 'en') =>
    view({ recheck: buildRecheck({ nodes, reviewRows: [], stalePaths: new Map(), mapCheck: found }), availability: 'measured', reading: found.state === 'reading', mapCheck: { found, scheduleId } }, locale);
  const ready: Extract<MapCheckRecheck, { state: 'ready' }> = {
    state: 'ready', checkedAt: '2026-12-17T03:00:02.000Z', notDated: 0, partlyListed: false, tooMany: false, namesGone: [], areaBehind: [], newlyStale: new Set(),
  };

  it('lists what the last map check alone can find under its date, and names a new finding', () => {
    render(withCheck({ ...ready, notDated: 3, partlyListed: true, areaBehind: [{ conceptId: 'capabilities/refund', daysBehind: 19, isNew: false }],
      namesGone: [{ conceptId: 'capabilities/account-closure', isNew: true, files: [{ path: 'src/closure.ts', deletedAt: '2026-11-02T12:00:00Z', isNew: true }] }] }, 'nightly'));
    const check = screen.getByTestId('recheck-map-check');
    expect(check).toHaveTextContent(/From the check of Dec 17/);
    expect(check).toHaveTextContent('3 concepts could not be compared in that check.');
    expect(check).toHaveTextContent('Some folders were not read in that check, so any concepts in them were not compared.');
    const [gone, behind] = within(check).getAllByTestId('recheck-row');
    expect(gone).toHaveTextContent('Its text names src/closure.ts, deleted on Nov 2, 2026');
    expect(gone).toHaveTextContent('New since the last check');
    expect(behind).toHaveTextContent('Its list of concepts changed 19 days after its description was last written');
    expect(behind).not.toHaveTextContent('New since the last check');
    expect(screen.getByTestId('recheck-section')).toHaveAttribute('data-recheck-total', '2');
  });

  it('names three files of a concept that names more, and says how many are left', () => {
    const files = ['a', 'b', 'c', 'd', 'e'].map((name) => ({ path: `src/${name}.ts`, deletedAt: null, isNew: name === 'e' }));
    render(withCheck({ ...ready, namesGone: [{ conceptId: 'capabilities/refund', isNew: true, files }] }));
    const row = screen.getByTestId('recheck-row');
    expect(within(row).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Its text names src/e.ts, which is gone', 'Its text names src/a.ts, which is gone', 'Its text names src/b.ts, which is gone', 'and 2 more files that are gone']);
  });

  it('offers the nightly check when none finished, and its own row once it is scheduled', () => {
    const { rerender } = render(withCheck({ state: 'none' }));
    expect(screen.getByTestId('recheck-map-check')).toHaveTextContent('No check has finished in this folder yet');
    expect(screen.getByRole('link', { name: 'Schedule the nightly check' }).getAttribute('href')).toContain('start=map-check');
    rerender(withCheck({ state: 'none' }, 'nightly'));
    expect(screen.getByRole('link', { name: 'Open Automations' }).getAttribute('href')).toContain('round=nightly');
  });

  it('never says nothing is due while the last check is being read or could not be read', () => {
    const { rerender } = render(withCheck({ state: 'reading' }));
    expect(screen.getByTestId('recheck-map-check')).toHaveTextContent('Reading the last check…');
    expect(screen.queryByTestId('recheck-empty')).not.toBeInTheDocument();
    rerender(withCheck({ state: 'failed' }));
    expect(screen.getByTestId('recheck-map-check')).toHaveTextContent('could not be read');
    expect(screen.queryByTestId('recheck-empty')).not.toBeInTheDocument();
  });

  it('draws a page of a long group and moves focus to the first row it adds', async () => {
    const many = Array.from({ length: 90 }, (_, index) => ({ id: `capability:${index}`, title: `Concept ${String(index).padStart(2, '0')}`, kind: 'capability', projectIds: [], evidenceIds: [`capabilities/c${index}`] }));
    const recheck = buildRecheck({ nodes: many as never, reviewRows: [], stalePaths: new Map(many.map((node) => [node.id, { path: 'src/a.ts', gone: false }])) });
    render(view({ recheck, availability: 'measured', reading: false, mapCheck: null }));
    expect(screen.getAllByTestId('recheck-row')).toHaveLength(40);
    fireEvent.click(screen.getByRole('button', { name: 'Show 40 more' }));
    expect(screen.getAllByTestId('recheck-row')).toHaveLength(80);
    await waitFor(() => expect(screen.getByRole('link', { name: 'Open the document of Concept 40' })).toHaveFocus());
    fireEvent.click(screen.getByRole('button', { name: 'Show 10 more' }));
    expect(screen.queryByTestId('recheck-show-more')).not.toBeInTheDocument();
  });
});
