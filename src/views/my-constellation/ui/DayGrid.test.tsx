import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import { dayGridOf } from '../model/day-grid';
import { DayGrid } from './DayGrid';

const page = (lastDate: string) => (
  <IntlProvider locale="en" messages={en} timeZone="UTC">
    <DayGrid grid={dayGridOf({ lastDate, days: [{ date: '2026-12-22', commits: 2, agents: [{ agent: 'claude', commits: 2 }, { agent: 'codex', commits: 1 }], sessions: 1 }] })} />
  </IntlProvider>
);

afterEach(() => vi.useRealTimers());

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
});

it('keeps a day\'s words over that day when a newer year begins a week later', () => {
  const { rerender } = render(page('2026-12-25'));
  fireEvent.focus(screen.getByRole('gridcell', { name: /December 22, 2026/ }));
  rerender(page('2026-12-28'));
  expect(screen.getByTestId('day-words').textContent).toContain('December 22');
  expect(screen.getByRole('gridcell', { name: 'Tuesday, December 22, Claude 2 commits · Codex 1 commit · 1 conversation begun' }).tabIndex).toBe(0);
});

it('drops the words of a day that a newer year no longer holds, and Tab stops at today again', () => {
  const { rerender } = render(page('2026-12-25'));
  fireEvent.focus(screen.getByRole('gridcell', { name: /December 22, 2025/ }));
  rerender(page('2026-12-28'));
  expect(screen.queryByTestId('day-words')).toBeNull();
  expect(screen.getByRole('gridcell', { name: /December 28/ }).tabIndex).toBe(0);
});

it('shows a day only once the pointer rests on it, and nothing a sweep went over', () => {
  vi.useFakeTimers();
  render(page('2026-12-28'));
  fireEvent.pointerOver(screen.getByRole('gridcell', { name: /December 21/ }));
  act(() => void vi.advanceTimersByTime(60));
  fireEvent.pointerOver(screen.getByRole('gridcell', { name: /December 22/ }));
  act(() => void vi.advanceTimersByTime(60));
  expect(screen.queryByTestId('day-words')).toBeNull();
  act(() => void vi.advanceTimersByTime(30));
  expect(screen.getByTestId('day-words').textContent).toBe('Tuesday, December 22Dec 22Claude2 commitsCodex1 commit1 conversation begun');
  fireEvent.pointerLeave(screen.getByRole('grid'));
  expect(screen.queryByTestId('day-words')).toBeNull();
});
