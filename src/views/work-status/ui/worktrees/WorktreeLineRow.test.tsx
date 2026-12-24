import { render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it } from 'vitest';

import type { WorktreeLine } from '@/shared/lib/work-status/signals/worktree-groups';

import en from '../../../../../messages/en.json';
import { WorktreeLineRow } from './WorktreeLineRow';

const NOW_MS = 1_766_000_000_000;
const HOUR_MS = 3_600_000;

const lineCommittedAgo = (elapsedMs: number): WorktreeLine => ({
  worktree: {
    id: 'x', path: '/repo/x', branch: 'x', head: 'abc', mainCheckout: false, missing: false, standing: 'ahead', ahead: 1,
    lastCommitAt: (NOW_MS - elapsedMs) / 1000, lastCommitAuthor: null, lock: null, acpAgents: [], agentProcesses: [],
  },
  left: { kind: 'commits', count: 1 },
  sessions: [],
});

it.each([
  [20 * 60_000, 'last commit 20 min ago'],
  [26 * HOUR_MS, 'last commit 26 h ago'],
  [3963 * HOUR_MS, 'last commit 165 days ago'],
])('says how long ago the last commit was, in days once it is old: %i ms', (elapsedMs, words) => {
  render(
    <IntlProvider locale="en" messages={en}>
      <ul><WorktreeLineRow line={lineCommittedAgo(elapsedMs)} activity={undefined} baseBranch="main" selected={null} onSelect={() => {}} nowMs={NOW_MS} /></ul>
    </IntlProvider>,
  );
  expect(screen.getByTestId('worktree-line').textContent?.toLowerCase()).toContain(words);
});
