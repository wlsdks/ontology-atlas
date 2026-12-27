import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import ko from '../../../../../messages/ko.json';
import { DeliverableList } from './DeliverableList';

describe.each([['en', en], ['ko', ko]] as const)('a deliverables list that could not be read (%s)', (locale, words) => {
  const show = (reason: string | null) => {
    const onReadAgain = vi.fn();
    render(
      <IntlProvider locale={locale} messages={words} timeZone="UTC">
        <DeliverableList items={[]} documents={new Map()} selection={{ kind: 'report' }} onSelect={() => {}} writing={null} writeBlocked={null}
          onWrite={() => {}} today="2026-12-22" listRead={{ state: 'failed', reason }} onReadAgain={onReadAgain} />
      </IntlProvider>,
    );
    return { row: screen.getByTestId('deliverable-list-failed'), onReadAgain };
  };

  it('says what is known about the failure and folds the text', () => {
    const { row, onReadAgain } = show('Permission denied (os error 13)');
    expect(row).toHaveTextContent(words.organization.deliverables.listFailed);
    expect(row).toHaveTextContent(words.failures['permission-denied']);
    expect(row).not.toHaveTextContent('os error');
    fireEvent.click(screen.getByRole('button', { name: words.agentTalk.trouble.details }));
    expect(row).toHaveTextContent('Permission denied (os error 13)');
    fireEvent.click(screen.getByTestId('deliverable-list-read-again'));
    expect(onReadAgain).toHaveBeenCalledOnce();
  });

  it('shows only its own sentence for a text nobody knows', () => {
    const { row } = show('thread panicked at judge.rs:41');
    expect(row).not.toHaveTextContent('panicked');
    expect(screen.getByRole('alert').textContent).toBe(words.organization.deliverables.listFailed);
  });

  it('offers no Details when no text came', () => {
    show(null);
    expect(screen.queryByTestId('failure-details')).toBeNull();
  });
});
