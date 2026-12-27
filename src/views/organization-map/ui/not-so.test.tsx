import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import type { OverviewDocument, RuleOutAsk } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import type { OrganizationMapDocument } from '@/widgets/organization-map';

import { DocumentPanel } from './DocumentPanel';

vi.mock('@/shared/ui/routing/link', () => ({ Link: ({ children }: { children: unknown }) => children }));

const doc = (slug: string, type: string, title: string) => ({ slug, type, title, x: 0, y: 0, home: null, notKnown: [], pastDue: false, degree: 0 }) as unknown as OrganizationMapDocument;
const LEDGER = doc('organization/systems/ledger', 'system', 'Ledger');
const LEAD = doc('organization/roles/lead', 'role', 'Claims lead');
const WORK = doc('organization/work/payout', 'work', 'Payout');
const claim = (ruledOut: string | null) => ({ basis: 'seen' as const, by: null, when: '2026-11-20', since: null, until: null, ruledOut, source: 's.md', quote: 'q', quoteChecked: true });
const detail = (ruledOut: string | null) => ({
  slug: LEDGER.slug, type: 'system', title: 'Ledger', summary: '', openQuestions: [],
  relations: [{ says: 'owned_by', one: true, answers: [{ answer: 'Claims lead', to: LEAD.slug, standing: ruledOut === null, retired: ruledOut ? 'ruledOut' : null, claims: [claim(ruledOut)], claimIds: ruledOut ? [] : ['a', 'b'] }] }],
}) as unknown as OverviewDocument;
const link = (from: string, says: string, to: string) => ({ from, says, to, bases: ['seen'], differs: false }) as never;
const PAYOUT = { slug: WORK.slug, relations: [{ says: 'uses', one: false, answers: [{ answer: 'Ledger', to: LEDGER.slug, standing: true, retired: null, claims: [claim(null)], claimIds: ['c'] }] }] } as unknown as OverviewDocument;
const ruling = (written: boolean, ask: RuleOutAsk | null = { claims: ['a', 'b'], standsAgain: [] }) => ({
  detailOf: (slug: string) => (slug === WORK.slug ? PAYOUT : null),
  ask: vi.fn().mockResolvedValue(ask),
  onRuleOut: vi.fn().mockResolvedValue(written),
});
const CONNECTIONS = [
  { link: link(LEDGER.slug, 'owned_by', LEAD.slug), neighbour: LEAD, outgoing: true },
  { link: link(WORK.slug, 'uses', LEDGER.slug), neighbour: WORK, outgoing: false },
];

function panel(props: Partial<Parameters<typeof DocumentPanel>[0]> = {}) {
  return (
    <IntlProvider locale="en" messages={en}>
      <DocumentPanel mapDocument={LEDGER} document={detail(null)} connections={CONNECTIONS} relationLabel={(says) => says} takeFocus={false} onSelect={() => undefined} onClose={() => undefined} {...props} />
    </IntlProvider>
  );
}
const button = (name: string) => screen.getByRole('button', { name });

it('says how many statements of which document are marked, and rules out exactly those once for a double press', async () => {
  const says = ruling(true);
  render(panel({ ruling: says }));
  fireEvent.click(button('This is not so: owned_by, Claims lead'));
  const question = await screen.findByTestId('organization-map-not-so-question');
  expect(question).toHaveTextContent('2 statements in Ledger will be marked as ruled out. They stay in the document.');
  expect(question).not.toHaveTextContent('stand again');
  const answer = { slug: LEDGER.slug, says: 'owned_by', answer: LEAD.slug };
  expect(says.ask.mock.calls).toEqual([[answer, ['a', 'b']]]);
  expect(says.onRuleOut).not.toHaveBeenCalled();
  const confirm = screen.getByTestId('organization-map-not-so-confirm');
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  await waitFor(() => expect(screen.queryByTestId('organization-map-not-so-question')).toBeNull());
  expect(says.onRuleOut.mock.calls).toEqual([[answer, { claims: ['a', 'b'], standsAgain: [] }]]);
  await waitFor(() => expect(screen.getByTestId('organization-map-panel-title')).toHaveFocus());
});

it('names the other document a line arrives from, and the older answer that would stand again', async () => {
  const says = ruling(true, { claims: ['c'], standsAgain: ['Old ledger'] });
  render(panel({ ruling: says }));
  fireEvent.click(button('This is not so: uses, Payout'));
  expect(await screen.findByTestId('organization-map-not-so-question')).toHaveTextContent('1 statement in Payout will be marked as ruled out. It stays in the document. Old ledger will stand again.');
  fireEvent.click(screen.getByTestId('organization-map-not-so-confirm'));
  const answer = { slug: WORK.slug, says: 'uses', answer: LEDGER.slug };
  await waitFor(() => expect(says.onRuleOut).toHaveBeenCalledWith(answer, { claims: ['c'], standsAgain: ['Old ledger'] }));
  expect(says.ask).toHaveBeenCalledWith(answer, ['c']);
});

it('rules nothing out on Escape, giving the focus back, and lets a refused question go', async () => {
  const says = ruling(false);
  render(panel({ ruling: says }));
  const mark = button('This is not so: owned_by, Claims lead');
  fireEvent.click(mark);
  fireEvent.keyDown(await screen.findByTestId('organization-map-not-so-cancel'), { key: 'Escape' });
  expect(screen.queryByTestId('organization-map-not-so-question')).toBeNull();
  expect(says.onRuleOut).not.toHaveBeenCalled();
  expect(mark).toHaveFocus();
  fireEvent.click(mark);
  fireEvent.click(await screen.findByTestId('organization-map-not-so-confirm'));
  await waitFor(() => expect(screen.queryByTestId('organization-map-not-so-question')).toBeNull());
  await waitFor(() => expect(mark).toHaveFocus());
});

it('opens only the question pressed last, and none when it could not be asked', async () => {
  let first: (ask: RuleOutAsk) => void = () => undefined;
  const says = ruling(true, null);
  says.ask.mockReturnValueOnce(new Promise((resolve) => { first = resolve; }));
  render(panel({ ruling: says }));
  fireEvent.click(button('This is not so: owned_by, Claims lead'));
  fireEvent.click(button('This is not so: uses, Payout'));
  await act(async () => first({ claims: ['a'], standsAgain: [] }));
  expect(says.ask).toHaveBeenCalledTimes(2);
  expect(screen.queryByTestId('organization-map-not-so-question')).toBeNull();
});

it('offers nothing outside the app, waits while an agent works, and says when the last answer was ruled out', () => {
  const { rerender } = render(panel());
  expect(screen.queryByTestId('organization-map-not-so')).toBeNull();
  rerender(panel({ ruling: ruling(true), writeBlocked: 'The agent is still working.' }));
  for (const mark of screen.getAllByTestId('organization-map-not-so')) expect(mark).toBeDisabled();
  rerender(panel({ document: detail('2026-11-25'), connections: [] }));
  expect(screen.getByTestId('organization-map-panel-row')).toHaveTextContent('Ruled out 2026-11-25');
});
