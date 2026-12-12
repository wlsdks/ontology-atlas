import { describe, expect, it } from 'vitest';

import type { HarnessImproveWeeklyRow } from '@/shared/lib/harness-improve/tauri-harness-improve';

import {
  formatBytes,
  keepPreviewText,
  partialLines,
  retentionDays,
  startingWeekAt,
  thisWeekEmpty,
  ticksShown,
  weekIndexOf,
} from './improve-format';

const WEEK = 7 * 24 * 60 * 60 * 1000;

describe('keepPreviewText', () => {
  it('copies the note Keep would create, then the one index line, as Rust writes them', () => {
    const text = keepPreviewText('atlas-long-call.md', { name: 'Run long', description: 'Use the background', body: 'Body.' });
    expect(text).toBe(
      'atlas-long-call.md\n\n---\nname: Run long\ndescription: Use the background\nmetadata:\n  type: feedback\n---\n\nBody.\n\nMEMORY.md\n\n- [Run long](atlas-long-call.md) — Use the background\n',
    );
  });
});

describe('formatBytes', () => {
  it('reads bytes under a kilobyte whole, and kilobytes with one decimal', () => {
    expect(formatBytes(132, 'en')).toBe('132 bytes');
    expect(formatBytes(11_480, 'en')).toBe('11.5 kB');
    expect(formatBytes(-240, 'en')).toBe('240 bytes');
  });
});

describe('partialLines', () => {
  it('counts the files each reason held back, in first-seen order', () => {
    expect(partialLines(['unreadable', 'denied', 'unreadable'])).toEqual([
      { reason: 'unreadable', count: 2 },
      { reason: 'denied', count: 1 },
    ]);
  });
});

describe('weekIndexOf', () => {
  it('finds the week a time falls in, and none before the first', () => {
    const weeks = [{ weekAtMs: 0, value: 1 }, { weekAtMs: WEEK, value: null }];
    expect(weekIndexOf(weeks, WEEK + 1)).toBe(1);
    expect(weekIndexOf(weeks, WEEK - 1)).toBe(0);
    expect(weekIndexOf(weeks, -1)).toBe(-1);
  });
});

describe('retentionDays', () => {
  it('names the days each retention keeps, and none under Off', () => {
    expect(retentionDays('d30')).toBe(30);
    expect(retentionDays('d365')).toBe(365);
    expect(retentionDays('off')).toBeNull();
  });
});

function weeklyRow(values: (number | null)[], ticks: number[] = []): HarnessImproveWeeklyRow {
  return {
    kind: 'bigOutput',
    startingPoint: 1,
    weeks: values.map((value, index) => ({ weekAtMs: index * WEEK, value })),
    ticks: ticks.map((atMs) => ({ atMs, kind: 'bigOutput' })),
  };
}

describe('startingWeekAt', () => {
  it('names the 7 days before the first week as the starting week', () => {
    expect(startingWeekAt(3 * WEEK)).toBe(2 * WEEK);
  });
});

describe('ticksShown', () => {
  it('needs the legend only when a tick falls in a week the table shows', () => {
    expect(ticksShown([weeklyRow([1, 2], [WEEK / 2])], 1)).toBe(false);
    expect(ticksShown([weeklyRow([1, 2], [WEEK / 2])], 0)).toBe(true);
    expect(ticksShown([weeklyRow([1, 2])], 0)).toBe(false);
  });
});

describe('thisWeekEmpty', () => {
  it('reads too early only when no row has a figure for the last week', () => {
    expect(thisWeekEmpty([weeklyRow([1, null]), weeklyRow([2, null])])).toBe(true);
    expect(thisWeekEmpty([weeklyRow([1, null]), weeklyRow([2, 0])])).toBe(false);
    expect(thisWeekEmpty([])).toBe(false);
  });
});
