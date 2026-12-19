import { render, screen } from '@testing-library/react';
import { IntlProvider, useTranslations } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import enMessages from '../../../../../messages/en.json';
import { HistoryPopover } from './HistoryPopover';

function Popover({ unreadable }: { unreadable: boolean }) {
  const t = useTranslations('acpChat');
  return (
    <HistoryPopover
      t={t}
      open
      rows={[]}
      unreadable={unreadable}
      listRef={{ current: null }}
      edge={{ top: false, bottom: false }}
      mask={undefined}
      onMeasure={vi.fn()}
      onPick={vi.fn()}
      onPickRun={vi.fn()}
    />
  );
}

const renderPopover = (unreadable: boolean) =>
  render(
    <IntlProvider locale="en" messages={enMessages}>
      <Popover unreadable={unreadable} />
    </IntlProvider>,
  );

describe('past chats the agent could not list', () => {
  it('says the list could not be read instead of showing an empty history', () => {
    renderPopover(true);
    expect(screen.getByTestId('acp-chat-history-unreadable')).toHaveTextContent(enMessages.acpChat.historyUnreadable);
  });

  it('says nothing when there is simply nothing to list', () => {
    renderPopover(false);
    expect(screen.queryByTestId('acp-chat-history-unreadable')).toBeNull();
  });
});
