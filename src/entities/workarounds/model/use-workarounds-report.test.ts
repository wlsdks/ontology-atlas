import { describe, expect, it } from 'vitest';

import type { WorkaroundReport, WorkaroundWeek } from '@/shared/lib/workarounds';

import { applyProgress } from './use-workarounds-report';

const week = (weekStart: string, total: number): WorkaroundWeek => ({ weekStart, commit: weekStart, total, byPlace: {} });
const now = (total: number, weeks: WorkaroundWeek[] = []): WorkaroundReport => ({
  status: 'ready',
  total,
  filesCounted: 10,
  unreadable: 0,
  offMapTotal: 0,
  places: [],
  weeks,
  historyStart: null,
  head: 'abc',
});

describe('the count as it arrives', () => {
  it('starts from the working tree and lays each week into the strip oldest first', () => {
    let report = applyProgress(null, { kind: 'now', report: now(9) });
    report = applyProgress(report, { kind: 'week', index: 2, week: week('2026-12-14', 9) });
    report = applyProgress(report, { kind: 'week', index: 1, week: week('2026-12-07', 12) });
    expect(report?.weeks.map((held) => held.weekStart)).toEqual(['2026-12-07', '2026-12-14']);
    expect(applyProgress(null, { kind: 'week', index: 1, week: week('2026-12-07', 12) })).toBeNull();
  });

  it('keeps the drawn weeks through a recount until its own arrive', () => {
    const drawn = now(9, [week('2026-12-07', 12), week('2026-12-14', 9)]);
    const recounted = applyProgress(drawn, { kind: 'now', report: now(7) });
    expect(recounted?.total).toBe(7);
    expect(recounted?.weeks).toHaveLength(2);
    expect(applyProgress(recounted, { kind: 'week', index: 2, week: week('2026-12-14', 7) })?.weeks.at(-1)?.total).toBe(7);
  });
});
