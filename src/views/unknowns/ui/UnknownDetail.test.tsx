import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';
import enMessages from '../../../../messages/en.json';
import { UnknownDetail } from './UnknownDetail';

vi.mock('@/shared/ui/routing/link', () => import('@/tests/helpers/address-link'));

/** A typed answer may not be recorded while the agent is still writing the same folder. */
const question: RecordedUnknown = { slug: 'capabilities/invoice', line: 14, statement: 'Does a refund reissue the invoice?', state: 'question', paths: ['src/billing/refund.ts'] };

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
  it('keeps the typed answer but holds the press, and says why, while the agent works', () => {
    const { onAnswer } = renderDetail({ answer: 'Yes, a credit note first.', answerBlockedReason: 'The agent is still working.' });
    expect(screen.getByLabelText('Your answer')).toHaveValue('Yes, a credit note first.');
    expect(screen.getByTestId('unknowns-record-answer')).toBeDisabled();
    expect(screen.getByText('The agent is still working.')).toHaveAttribute('id', 'unknowns-answer-blocked');
    fireEvent.submit(screen.getByTestId('unknowns-answer-form'));
    expect(onAnswer).not.toHaveBeenCalled();
  });
});
