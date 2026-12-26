import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';
import enMessages from '../../../../messages/en.json';
import koMessages from '../../../../messages/ko.json';
import { UnknownDetail } from './UnknownDetail';

vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

/** A typed answer may not be recorded while the agent is still writing the same folder. */
const question: RecordedUnknown = { slug: 'capabilities/invoice', line: 14, statement: 'Does a refund reissue the invoice?', state: 'question', paths: ['src/billing/refund.ts'] };

function renderDetail(props: Partial<ComponentProps<typeof UnknownDetail>> = {}, locale: 'en' | 'ko' = 'en') {
  const onAnswer = vi.fn();
  const onAnswerChange = vi.fn();
  render(
    <IntlProvider locale={locale} messages={locale === 'ko' ? koMessages : enMessages}>
      <UnknownDetail
        row={question}
        reserved={false}
        fresh={false}
        labels={new Map([['capabilities/invoice', { title: 'Invoice', kind: 'capability' }]])}
        domainOf={() => null}
        siblings={[]}
        unreadPlace={null}
        onCheckLine={null}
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
  it('sends an answer with the command key and Enter, and never with Enter alone', () => {
    const platform = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    onTestFinished(() => platform.mockRestore());
    const { onAnswer } = renderDetail({ answer: 'Yes, a credit note first.' });
    const field = screen.getByLabelText('Your answer');
    expect(fireEvent.keyDown(field, { key: 'Enter' }), 'Enter breaks the line').toBe(true);
    expect(onAnswer).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: 'Enter', metaKey: true });
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('unknowns-record-answer')).toHaveAttribute('aria-keyshortcuts', 'Meta+Enter');
  });

  it('keeps the typed answer but holds the press, and says why, while the agent works', () => {
    const { onAnswer } = renderDetail({ answer: 'Yes, a credit note first.', answerBlockedReason: 'The agent is still working.' });
    expect(screen.getByLabelText('Your answer')).toHaveValue('Yes, a credit note first.');
    expect(screen.getByTestId('unknowns-record-answer')).toBeDisabled();
    expect(screen.getByText('The agent is still working.')).toHaveAttribute('id', 'unknowns-answer-blocked');
    fireEvent.submit(screen.getByTestId('unknowns-answer-form'));
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it('says what stops an answer before it is typed, with the press that ends it', () => {
    const connect = vi.fn();
    renderDetail({ answerBlockedReason: 'Saving an answer needs a coding agent.', answerUnblock: { label: 'Connect a coding agent', onPress: connect } });
    const reason = screen.getByText('Saving an answer needs a coding agent.');
    expect(reason.compareDocumentPosition(screen.getByLabelText('Your answer')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Connect a coding agent' }));
    expect(connect).toHaveBeenCalledOnce();
    // The press that cannot record yet is not drawn beside the one that can be made.
    expect(screen.queryByTestId('unknowns-record-answer')).toBeNull();
  });

  it('keeps words typed before the document was set aside, sends none, and offers no field without them', () => {
    const { onAnswer } = renderDetail({ reserved: true, answer: 'Yes, a credit note first.' });
    expect(screen.getByLabelText('Your answer')).toHaveValue('Yes, a credit note first.');
    fireEvent.submit(screen.getByTestId('unknowns-answer-form'));
    expect(onAnswer).not.toHaveBeenCalled();
    cleanup();
    renderDetail({ reserved: true });
    expect(screen.queryByLabelText('Your answer')).toBeNull();
  });

  it('shows the English mark as it is written, and tells another reader what it means', () => {
    renderDetail({ answer: '네, 대변표를 먼저 내요.' }, 'ko');
    expect(screen.getByTestId('unknowns-diff-added')).toHaveTextContent("(a person's answer, 2026-12-18)");
    expect(screen.getByTestId('unknowns-diff-means')).toHaveTextContent('사람의 답, 2026-12-18');
    cleanup();
    renderDetail({ answer: 'Yes, a credit note first.' });
    expect(screen.queryByTestId('unknowns-diff-means')).toBeNull();
  });

  it('puts a person who came to answer straight into the field', () => {
    renderDetail({ answerOnArrival: true });
    expect(screen.getByLabelText('Your answer')).toHaveFocus();
  });
});
