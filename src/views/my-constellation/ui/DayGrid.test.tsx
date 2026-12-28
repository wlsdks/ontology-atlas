import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import { dayGridOf } from '../model/day-grid';
import { DayGrid } from './DayGrid';

const page = (lastDate: string) => (
  <IntlProvider locale="en" messages={en} timeZone="UTC">
    <DayGrid grid={dayGridOf({ lastDate, days: [{ date: '2026-12-22', commits: 2, sessions: 1 }] })} />
  </IntlProvider>
);

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
});

it('keeps a day\'s words over that day when a newer year begins a week later', () => {
  const { rerender } = render(page('2026-12-25'));
  fireEvent.focus(screen.getByRole('gridcell', { name: /December 22, 2026/ }));
  rerender(page('2026-12-28'));
  expect(screen.getByTestId('day-words').textContent).toContain('December 22');
  expect(screen.getByRole('gridcell', { name: 'Tuesday, December 22, 2 commits · 1 conversation begun' }).tabIndex).toBe(0);
});

it('drops the words of a day that a newer year no longer holds, and Tab stops at today again', () => {
  const { rerender } = render(page('2026-12-25'));
  fireEvent.focus(screen.getByRole('gridcell', { name: /December 22, 2025/ }));
  rerender(page('2026-12-28'));
  expect(screen.queryByTestId('day-words')).toBeNull();
  expect(screen.getByRole('gridcell', { name: /December 28/ }).tabIndex).toBe(0);
});
