import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it } from 'vitest';

import type { WorktreeLine } from '@/shared/lib/work-status/signals/worktree-groups';

import en from '../../../../../messages/en.json';
import { sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';
import { WorktreeLineRow } from './WorktreeLineRow';

const NOW_MS = 1_766_000_000_000;
const HOUR_MS = 3_600_000;

const lineCommittedAgo = (elapsedMs: number): WorktreeLine => ({
  worktree: {
    id: 'x', path: '/repo/x', branch: 'x', head: 'abc', mainCheckout: false, missing: false, standing: 'ahead', ahead: 1,
    lastCommitAt: (NOW_MS - elapsedMs) / 1000, lastCommitAuthor: null, lock: null, agentProcesses: [],
  },
  left: { kind: 'commits', count: 1 },
  sessions: [],
});

it.each([
  [20 * 60_000, 'committed 20 min ago'],
  [26 * HOUR_MS, 'committed 26 h ago'],
  [3963 * HOUR_MS, 'committed 165 days ago'],
])('says how long ago the last commit was, in days once it is old: %i ms', (elapsedMs, words) => {
  render(
    <IntlProvider locale="en" messages={en}>
      <ul><WorktreeLineRow line={lineCommittedAgo(elapsedMs)} activity={undefined} baseBranch="main" selected={null} onSelect={() => {}} nowMs={NOW_MS} /></ul>
    </IntlProvider>,
  );
  expect(screen.getByTestId('worktree-line').textContent?.toLowerCase()).toContain(words);
});

it('names every session at work there, and marks the row of the one that is chosen', () => {
  const [first, second] = [sessionOf(1), sessionOf(2)];
  const line: WorktreeLine = { ...lineCommittedAgo(0), sessions: [{ session: first, home: true }, { session: second, home: true }] };
  render(
    <IntlProvider locale="en" messages={en}>
      <ul><WorktreeLineRow line={line} activity={undefined} baseBranch="main" selected={second} onSelect={() => {}} nowMs={NOW_MS} /></ul>
    </IntlProvider>,
  );
  expect(screen.getAllByRole('button').map(button => button.textContent)).toEqual([first.name, second.name]);
  expect(screen.getByRole('button', { pressed: true })).toHaveTextContent(second.name);
  expect(screen.getByTestId('worktree-line')).toHaveAttribute('data-marked');
});
