import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import type { OverviewDocument } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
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
  relations: [{ says: 'owned_by', one: true, answers: [{ answer: 'Claims lead', to: LEAD.slug, standing: ruledOut === null, retired: ruledOut ? 'ruledOut' : null, claims: [claim(ruledOut)] }] }],
}) as unknown as OverviewDocument;
const link = (from: string, says: string, to: string) => ({ from, says, to, bases: ['seen'], differs: false }) as never;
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

it('rules out the picked answer once for a double press, after saying that it stays in the document', async () => {
  const onRuleOut = vi.fn().mockResolvedValue(true);
  render(panel({ onRuleOut }));
  fireEvent.click(button('This is not so: owned_by, Claims lead'));
  expect(screen.getByTestId('organization-map-not-so-question')).toHaveTextContent('It stays in the document as ruled out.');
  expect(onRuleOut).not.toHaveBeenCalled();
  const confirm = screen.getByTestId('organization-map-not-so-confirm');
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  await waitFor(() => expect(screen.queryByTestId('organization-map-not-so-question')).toBeNull());
  expect(onRuleOut.mock.calls).toEqual([[{ slug: LEDGER.slug, says: 'owned_by', answer: LEAD.slug }]]);
  expect(screen.getByTestId('organization-map-panel-title')).toHaveFocus();
});

it('rules out a line that arrives here in the document that says it', async () => {
  const onRuleOut = vi.fn().mockResolvedValue(true);
  render(panel({ onRuleOut }));
  fireEvent.click(button('This is not so: uses, Payout'));
  fireEvent.click(screen.getByTestId('organization-map-not-so-confirm'));
  await waitFor(() => expect(onRuleOut).toHaveBeenCalledWith({ slug: WORK.slug, says: 'uses', answer: LEDGER.slug }));
});

it('answers no to Escape, giving the focus back, and keeps the question after a refusal', async () => {
  const onRuleOut = vi.fn().mockResolvedValue(false);
  render(panel({ onRuleOut }));
  const mark = button('This is not so: owned_by, Claims lead');
  fireEvent.click(mark);
  fireEvent.keyDown(screen.getByTestId('organization-map-not-so-cancel'), { key: 'Escape' });
  expect(screen.queryByTestId('organization-map-not-so-question')).toBeNull();
  expect(mark).toHaveFocus();
  fireEvent.click(mark);
  fireEvent.click(screen.getByTestId('organization-map-not-so-confirm'));
  await waitFor(() => expect(screen.getByTestId('organization-map-not-so-confirm')).toBeEnabled());
});

it('offers nothing outside the app, waits while an agent works, and says when the last answer was ruled out', () => {
  const { rerender } = render(panel());
  expect(screen.queryByTestId('organization-map-not-so')).toBeNull();
  rerender(panel({ onRuleOut: vi.fn(), writeBlocked: 'The agent is still working.' }));
  for (const mark of screen.getAllByTestId('organization-map-not-so')) expect(mark).toBeDisabled();
  rerender(panel({ document: detail('2026-11-25'), connections: [] }));
  expect(screen.getByTestId('organization-map-panel-row')).toHaveTextContent('Ruled out 2026-11-25');
});
