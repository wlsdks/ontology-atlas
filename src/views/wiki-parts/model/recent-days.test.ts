import { describe, expect, it } from 'vitest';

import type { RecentChange } from '@/shared/contract/wiki';

import { recentDays } from './recent-days';

const at = (day: number, hour: number): RecentChange => ({
  part: { kind: 'folder', path: `src/${day}-${hour}` },
  change: { commit: 'a', committedAt: new Date(2026, 11, day, hour).toISOString(), title: '', lead: '', paragraphs: [], lines: 1, files: [], moreFiles: 0, shapes: [] },
});

describe('the days of the first screen', () => {
  it('calls a change of the last evening yesterday from the first minute of the day', () => {
    const days = recentDays([at(29, 0), at(28, 23), at(28, 1), at(26, 12)], new Date(2026, 11, 29, 0, 1).getTime());
    expect(days.map(({ ago, changes }) => [ago, changes.length])).toEqual([[0, 1], [1, 2], [3, 1]]);
  });
});
