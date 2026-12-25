import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import ko from '../../../../../messages/ko.json';
import type { Monitor } from '../../model/monitor-view';
import { monitorOf } from '../../model/monitor.fixture';
import { ComputerLine } from './ComputerLine';

const draw = (locale: 'en' | 'ko', patch: Partial<Monitor>) => render(
  <IntlProvider locale={locale} messages={locale === 'en' ? en : ko} timeZone="UTC"><ComputerLine monitor={monitorOf(patch)} /></IntlProvider>,
);

afterEach(cleanup);

// 248 px hold about 30 letters beside "This computer"; the two names apart, each with "not read", need 40.
it.each(['en', 'ko'] as const)('says once, in %s, that neither figure is read, so the line stays one line', (locale) => {
  draw(locale, { platform: 'linux' });
  const words = (locale === 'en' ? en : ko).workStatus.startWork;
  expect(screen.getByTestId('work-computer')).toHaveTextContent(new RegExp(`^${words.computer}\\s*${words.vitals.unread}$`));
  expect(words.vitals.unread.length).toBeLessThanOrEqual(20);
});

it.each([['macos', 'resources'], ['linux', 'worktrees']] as const)('opens on %s a tab with something to read, %s', (platform, tab) => {
  const openTab = vi.fn();
  draw('en', { platform, go: { ...monitorOf({}).go, openTab } });
  fireEvent.click(screen.getByTestId('work-computer'));
  expect(openTab).toHaveBeenCalledExactlyOnceWith(tab);
});
