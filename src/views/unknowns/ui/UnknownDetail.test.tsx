import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';
import enMessages from '../../../../messages/en.json';
import { UnknownDetail } from './UnknownDetail';

vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

/** The selected line in full: which lines take an answer, what it changes, and when it may start. */

const question: RecordedUnknown = { slug: 'capabilities/invoice', line: 14, statement: 'Does a refund reissue the invoice?', state: 'question', paths: ['src/billing/refund.ts'] };
const runLine: RecordedUnknown = { slug: 'capabilities/checkout', line: 32, statement: 'Run the approval suite.', state: 'needsRun', paths: [] };
const raised: RecordedUnknown = { slug: 'capabilities/checkout', line: null, statement: '', state: 'raised', paths: [] };
const unread: RecordedUnknown = { slug: 'capabilities/invoice', line: 12, statement: 'The rounding rule was not traced.', state: 'unread', paths: [] };

function renderDetail(props: Partial<ComponentProps<typeof UnknownDetail>> = {}) {
  const onAnswer = vi.fn();
  const onAnswerChange = vi.fn();
  render(
    <IntlProvider locale="en" messages={enMessages}>
      <UnknownDetail
        row={question}
        reserved={false}
        fresh={false}
        labels={new Map([['capabilities/invoice', { title: 'Invoice', kind: 'capability' }]])}
        domainOf={() => null}
        siblings={[]}
        unreadPlace={null}
        today="2026-12-18"
        answer=""
        onAnswerChange={onAnswerChange}
        answerBlockedReason={null}
        onAnswer={onAnswer}
        onSelectSibling={vi.fn()}
        {...props}
      />
    </IntlProvider>,
  );
  return { onAnswer, onAnswerChange };
}

describe('UnknownDetail', () => {
  it('gives a reserved document only its door: no answer field and no map link', () => {
    renderDetail({ row: raised, reserved: true });
    expect(screen.getByTestId('unknowns-detail')).toHaveAttribute('data-unknown-state', 'raised');
    expect(screen.getByTestId('unknowns-detail-reserved')).toHaveTextContent('A person reserved this document. Open it to decide.');
    expect(screen.getByTestId('unknowns-open-document')).toBeInTheDocument();
    expect(screen.queryByTestId('unknowns-show-on-map')).toBeNull();
    expect(screen.queryByTestId('unknowns-answer')).toBeNull();
  });

  it("says a reserved document's question is reserved and offers no answer field", () => {
    renderDetail({ reserved: true });
    expect(screen.getByTestId('unknowns-detail-statement')).toHaveTextContent('Does a refund reissue the invoice?');
    expect(screen.getByTestId('unknowns-detail-reserved')).toHaveTextContent('A person reserved this document. Open it to decide.');
    expect(screen.queryByLabelText('Your answer')).toBeNull();
  });

  it('shows the answer as the change it makes, and asks for the done item only on the last open line', () => {
    renderDetail({ answer: 'Yes, a credit note first.', siblings: [unread] });
    expect(screen.getByTestId('unknowns-detail-paths')).toHaveTextContent('src/billing/refund.ts');
    expect(screen.getByTestId('unknowns-diff-removed')).toHaveTextContent('Does a refund reissue the invoice?');
    expect(screen.getByTestId('unknowns-diff-added')).toHaveTextContent("Yes, a credit note first. (a person's answer, 2026-12-18)");
    expect(screen.queryByTestId('unknowns-diff-done')).toBeNull();
    expect(screen.getByTestId('unknowns-show-on-map').getAttribute('href')).toMatch(/^\/topology\/?\?p=/);
  });

  it('adds the done item when the question is the concept\'s last open line', () => {
    renderDetail({ answer: 'Yes.' });
    expect(screen.getByTestId('unknowns-diff-done')).toHaveTextContent('- [x] Nothing open: answered on 2026-12-18.');
  });

  it('asks a run line for what the run showed, and records it only once something is typed', () => {
    const { onAnswer } = renderDetail({ row: runLine });
    const field = screen.getByLabelText('What the run showed');
    expect(field).toHaveAttribute('placeholder', 'Write what the run showed');
    expect(screen.getByTestId('unknowns-record-answer')).toHaveTextContent('Record the result');
    expect(screen.getByTestId('unknowns-record-answer')).toBeDisabled();
    fireEvent.click(screen.getByTestId('unknowns-record-answer'));
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it('sends the typed answer with its subject and date', () => {
    const { onAnswer } = renderDetail({ answer: 'Yes, a credit note first.' });
    fireEvent.click(screen.getByTestId('unknowns-record-answer'));
    expect(onAnswer).toHaveBeenCalledWith('Yes, a credit note first.', 'question', '2026-12-18');
  });

  it('keeps the typed answer but holds the press, and says why, while the agent works', () => {
    const { onAnswer } = renderDetail({ answer: 'Yes, a credit note first.', answerBlockedReason: 'The agent is still working.' });
    expect(screen.getByLabelText('Your answer')).toHaveValue('Yes, a credit note first.');
    expect(screen.getByTestId('unknowns-record-answer')).toBeDisabled();
    expect(screen.getByText('The agent is still working.')).toHaveAttribute('id', 'unknowns-answer-blocked');
    fireEvent.submit(screen.getByTestId('unknowns-answer-form'));
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it("places a Not read yet line in the next read's slots", () => {
    const other = { ...unread, line: 13 };
    renderDetail({ row: unread, unreadPlace: { kind: 'batch', batch: [other, unread, { ...unread, slug: 'capabilities/cart', line: 20 }] } });
    expect(screen.getByTestId('unknowns-detail-next')).toHaveAttribute('data-place', 'batch');
    expect(screen.getByTestId('unknowns-detail-next')).toHaveTextContent('2 / 3');
    expect(screen.queryByTestId('unknowns-answer')).toBeNull();
  });
});
