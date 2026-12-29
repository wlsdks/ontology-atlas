import { describe, expect, it } from 'vitest';

import { dayAfterKey, dayGridOf } from './day-grid';

const day = (date: string, commits: number, sessions = 0) => ({ date, commits, sessions, agents: commits > 0 ? [{ agent: 'claude' as const, commits }] : [] });

describe('dayGridOf', () => {
  it.each([
    ['2026-12-28', 365, '2025-12-29'],
    ['2027-01-03', 371, '2025-12-29'],
  ])('begins on a Monday 52 weeks before the week of %s and ends on it', (lastDate, count, first) => {
    const { days } = dayGridOf({ lastDate, days: [] });
    expect([days.length, days[0]!.date, days.at(-1)!.date]).toEqual([count, first, lastDate]);
  });

  it('steps a day by the quartiles of the days with a record, and leaves a rest day out of them', () => {
    const { days, recorded } = dayGridOf({ lastDate: '2026-12-28', days: [day('2026-12-21', 1), day('2026-12-22', 1, 1), day('2026-12-23', 3), day('2026-12-24', 3, 1), day('2026-12-25', 0)] });
    expect(days.slice(-8).map(({ step }) => step)).toEqual([1, 2, 3, 4, 0, 0, 0, 0]);
    expect(recorded).toBe(4);
  });

  it('tells apart the two days of one name a grid longer than a year holds', () => {
    const twins = (lastDate: string) => dayGridOf({ lastDate, days: [] }).days.flatMap(({ date, hasTwin }) => (hasTwin ? [date] : []));
    expect(twins('2026-12-28')).toEqual([]);
    expect(twins('2026-12-25')).toEqual(['2025-12-22', '2025-12-23', '2025-12-24', '2025-12-25', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25']);
  });

  it('counts only the days it draws', () => {
    expect(dayGridOf({ lastDate: '2026-12-28', days: [day('2025-12-24', 5), day('2025-12-29', 5)] }).recorded).toBe(1);
  });

  it('counts the days of each agent, a day of two for both, and names none that has no day', () => {
    const { agents, days } = dayGridOf({
      lastDate: '2026-12-28',
      days: [day('2026-12-26', 1), { ...day('2026-12-27', 2), agents: [{ agent: 'claude', commits: 2 }, { agent: 'codex', commits: 1 }] }, day('2026-12-28', 0, 1), day('2025-12-20', 4)],
    });
    expect(agents).toEqual([{ agent: 'claude', days: 2 }, { agent: 'codex', days: 1 }]);
    expect(days.at(-2)).toMatchObject({ commits: 2, agents: [{ agent: 'claude', commits: 2 }, { agent: 'codex', commits: 1 }] });
  });

  it('names a month over the first week that begins in it', () => {
    const { months, days } = dayGridOf({ lastDate: '2026-12-28', days: [] });
    expect(months).toHaveLength(12);
    expect(months.map(({ week, date }) => days[week * 7]!.date === date)).not.toContain(false);
    expect(months[0]!.date).toBe('2026-01-05');
  });
});

describe('dayAfterKey', () => {
  it('moves by day and week, to the ends, and stays at an edge', () => {
    expect(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].map((key) => dayAfterKey(key, 10, 365))).toEqual([9, 11, 3, 17, 0, 364]);
    expect([dayAfterKey('ArrowLeft', 3, 365), dayAfterKey('ArrowDown', 364, 365), dayAfterKey('Enter', 3, 365)]).toEqual([3, 364, null]);
  });
});
