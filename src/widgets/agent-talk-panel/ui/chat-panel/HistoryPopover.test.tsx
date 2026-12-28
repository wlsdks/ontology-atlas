import { createRef } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { HistoryRow } from '../../model/mapping-run-history';
import type { ChatT } from './chat-panel-props';
import { HistoryPopover } from './HistoryPopover';

const t = ((key: string) => key) as unknown as ChatT;
const talk = (id: number, updatedAt: string | null, over = {}): HistoryRow => ({ kind: 'conversation', session: { sessionId: `c-${id}`, cwd: '/v', title: '/goal', updatedAt, ...over } });
const rows = [talk(1, '2026-01-05T11:05:00Z'), talk(2, '2026-01-05T09:41:00Z', { cannotGoOn: 'only-read' }), talk(3, null)];
const list = (open: boolean) => (
  <IntlProvider locale="en" timeZone="UTC">
    <HistoryPopover t={t} open={open} isUnderHead rows={rows} marks={null} unreadable={false} listRef={createRef()} edge={{ top: false, bottom: false }} mask={undefined} onMeasure={vi.fn()} onPick={vi.fn()} onPickRun={vi.fn()} />
  </IntlProvider>
);
const said = () => screen.getAllByTestId('talk-history-item').map(({ textContent }) => textContent?.replace('/goal', '').trim());

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime('2026-01-05T12:00:00Z');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('tells two past chats of one day apart by their time', () => {
  render(list(true));
  expect(said()).toEqual(['11:05', '09:41 \u00B7 historyCannotGoOn.only-read', '']);
});

it('counts what is today from when it opens, not from when the panel did', () => {
  const { rerender } = render(list(false));
  vi.setSystemTime('2026-01-06T08:00:00Z');
  rerender(list(true));
  expect(said()[0]).toBe('Mon 11:05');
});
