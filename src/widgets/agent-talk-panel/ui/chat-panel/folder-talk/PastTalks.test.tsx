import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import type { HistoryRow } from '../../../model/mapping-run-history';
import type { ChatT } from '../chat-panel-props';
import { PastTalks } from './PastTalks';

const t = ((key: string) => key) as unknown as ChatT;
const talk = (id: number, title: string | null, updatedAt: string | null): HistoryRow => ({ kind: 'conversation', session: { sessionId: `c-${id}`, cwd: '/v', title, updatedAt } });

it('shows the five latest conversations, each one press from going on', () => {
  const onPick = vi.fn();
  render(
    <IntlProvider locale="en" timeZone="UTC">
      <PastTalks t={t} rows={[talk(1, 'Which orders are late?', '2026-01-05T09:41:00Z'), talk(2, null, null), talk(3, 'c', null), talk(4, 'd', null), talk(5, 'e', null), talk(6, 'f', null)]} marks={null} onPick={onPick} onPickRun={vi.fn()} />
    </IntlProvider>,
  );
  const rows = screen.getAllByRole('button');
  expect(rows).toHaveLength(5);
  expect(rows[0]).toHaveTextContent('Which orders are late?Jan 5 09:41');
  expect(rows[1]).toHaveTextContent(/^untitled$/);
  fireEvent.click(rows[0]!);
  expect(onPick).toHaveBeenCalledWith('c-1');
});
