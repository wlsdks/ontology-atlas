import { renderHook } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import en from '../../../../messages/en.json';
import { beginScheduledRun, stageOf, type ScheduledRun } from '../model/scheduled-run';
import { useScheduledRunCopy } from './use-scheduled-run-copy';

const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider locale="en" messages={en}>{children}</IntlProvider>;
const marks = { page: (name: ReactNode) => name, count: (count: ReactNode) => count };

describe('the card of a run Review started', () => {
  const run = beginScheduledRun({ id: 'a-1', roundId: 'recheck-review', name: 'Reading what waits', lane: 'review', folder: 'local:launch', startedAt: 1 });
  const ended = (outcome: 'rechecked' | 'failed'): ScheduledRun => ({ ...run, phase: 'ended', result: { outcome, checked: 14, stale: 3, written: 11, summary: '' } });
  const copyOf = (of: ScheduledRun) => renderHook(() => useScheduledRunCopy(of, '0:12', marks), { wrapper }).result.current;

  it('leads to Review, where its results are', () => {
    expect(stageOf(run)).toBe('review');
  });

  it('says how many wait for another press', () => {
    const result = { outcome: 'rechecked' as const, checked: 10, stale: 7, unread: 4, written: 7, summary: '' };
    expect(copyOf({ ...run, phase: 'ended', result }).line).toBe('An agent read 10 descriptions. 4 are not read yet and wait in Review.');
  });

  it('counts what is left for the person, and speaks of no next scheduled time', () => {
    expect(copyOf(ended('rechecked'))).toMatchObject({ title: '3 left for you to review', tint: 'success' });
    expect(copyOf(ended('failed'))).toMatchObject({ line: en.workCard.review.failedBody, tint: 'amber' });
  });
});
