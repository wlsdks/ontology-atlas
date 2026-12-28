import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import type { WorktreeActivity, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';

import en from '../../../../../messages/en.json';
import ko from '../../../../../messages/ko.json';
import type { Monitor, MonitorTab } from '../../model/monitor-view';
import { monitorOf } from '../../model/monitor.fixture';
import { Places } from './Places';

const draw = (locale: 'en' | 'ko', patch: Partial<Monitor>, place: MonitorTab = 'sessions', freeGb: number | null = null, hasTrees = true) => render(
  <IntlProvider locale={locale} messages={locale === 'en' ? en : ko} timeZone="UTC"><Places monitor={monitorOf(patch)} place={place} freeGb={freeGb} hasTrees={hasTrees} /></IntlProvider>,
);

afterEach(cleanup);

// 201 px hold about 30 letters; the two names apart, each with "not read", need 40.
it.each(['en', 'ko'] as const)('says once, in %s, that neither figure is read, so it stays one line', (locale) => {
  draw(locale, { platform: 'windows' });
  const words = (locale === 'en' ? en : ko).workStatus.startWork;
  expect(screen.getByTestId('work-computer')).toHaveTextContent(new RegExp(`^${words.computer}\\s*${words.vitals.unread}$`));
  expect(words.vitals.unread.length).toBeLessThanOrEqual(20);
});

it('leaves this computer out on Linux, which tells nothing of it, and keeps the worktrees', () => {
  draw('en', { platform: 'linux' });
  expect(screen.queryByTestId('work-computer')).toBeNull();
  expect(screen.getByTestId('work-worktrees')).toBeInTheDocument();
});

it('tells of this computer alone where no repository is read', () => {
  draw('en', {}, 'sessions', null, false);
  expect(screen.getByTestId('work-computer')).toBeInTheDocument();
  expect(screen.queryByTestId('work-worktrees')).toBeNull();
});

it.each([
  ['work-computer', 'sessions', 'computer'],
  ['work-computer', 'resources', 'sessions'],
  ['work-computer', 'timeline', 'sessions'],
  ['work-computer', 'worktrees', 'computer'],
  ['work-worktrees', 'sessions', 'worktrees'],
  ['work-worktrees', 'worktrees', 'sessions'],
] as const)('goes with a press on %s while %s is shown to %s', (row, place, to) => {
  const openTab = vi.fn();
  draw('en', { go: { ...monitorOf({}).go, openTab, openComputer: () => openTab('computer') } }, place);
  fireEvent.click(screen.getByTestId(row));
  expect(openTab).toHaveBeenCalledExactlyOnceWith(to);
});

it('tells what the worktrees hold only once each has been read, and leaves out a kind there is none of', () => {
  const tree = (id: string, standing: WorktreeRow['standing']) => ({ id, path: `/repo/${id}`, branch: id, missing: false, standing, ahead: 0, agentProcesses: [] }) as unknown as WorktreeRow;
  const read = (uncommitted: number) => ({ uncommitted }) as WorktreeActivity;
  const said = () => screen.getByTestId('work-worktrees').textContent;
  const worktrees = [tree('a', 'ahead'), tree('b', 'merged')];
  const { rerender } = draw('en', { worktrees, activity: new Map([['a', read(2)]]) });
  const show = (activity: Monitor['activity']) => rerender(<IntlProvider locale="en" messages={en} timeZone="UTC"><Places monitor={monitorOf({ worktrees, activity })} place="sessions" freeGb={null} hasTrees /></IntlProvider>);
  expect(said()).toBe('WorktreesReading');
  show(new Map([['a', read(2)], ['b', read(0)]]));
  expect(said()).toBe('WorktreesChanges left in 1, 1 merged');
  show(new Map([['a', read(2)], ['b', read(1)]]));
  expect(said()).toBe('WorktreesChanges left in 2');
});

it('says how little disk is left in place of the two shares', () => {
  draw('en', {}, 'sessions', 12);
  expect(screen.getByTestId('work-disk')).toHaveTextContent('12');
});
