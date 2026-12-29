import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { dropRouteCrossfade, navigateWithCrossfade, settleRouteCrossfade } from '@/shared/lib/navigation/route-crossfade';
import { renderInAppRouter } from '@/tests/helpers/app-router';
import en from '../../../messages/en.json';

vi.mock('@/shared/lib/work-status/tauri-work-status', async (original) => ({ ...(await original<object>()), isWorkStatusAvailable: () => true }));

import { StatusBarSeat } from './StatusBarSeat';

let pane: HTMLElement;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  pane = document.body.appendChild(document.createElement('div'));
  pane.setAttribute('data-app-shell-pane-frame', '');
});
afterEach(() => {
  cleanup();
  dropRouteCrossfade();
  vi.advanceTimersByTime(1_000);
  vi.useRealTimers();
  pane.remove();
});

it('opens the worktrees over a screen pressed in the menu just before, which does not open after them', async () => {
  settleRouteCrossfade('/work-status');
  const { history } = await renderInAppRouter(
    <IntlProvider locale="en" messages={en}><StatusBarSeat pathname="/work-status" /></IntlProvider>,
    { address: '/en/work-status/' },
  );
  const openChanges = vi.fn();
  expect(navigateWithCrossfade('/changes/', openChanges, { currentPathname: '/en/work-status/' })).toBe('crossfade');

  await act(async () => {
    fireEvent.click(screen.getByTestId('work-worktrees'));
    await vi.advanceTimersByTimeAsync(1_000);
  });

  expect(history.location.href).toBe('/en/work-status/?view=worktrees');
  expect(openChanges, 'the earlier press took the place of the later one').not.toHaveBeenCalled();
});
