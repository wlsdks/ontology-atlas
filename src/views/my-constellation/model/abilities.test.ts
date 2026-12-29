import { describe, expect, it } from 'vitest';

import type { SessionWeek, WorkWeek, WorkYear } from '@/shared/contract/agent-harness';

import { abilitiesOf, FIRST_DISTANCE } from './abilities';

const dateAt = (day: number) => new Date(Date.UTC(2026, 0, 5 + day)).toISOString().slice(0, 10);

const QUIET_SESSIONS: SessionWeek = {
  sessions: 0, days: 0, typedMessages: 0, mainToolCalls: 0, runToolCalls: 0, subagentRuns: 0, teammateRuns: 0, turnMs: 0, longestSessionTurnMs: 0, timedSessions: 0, sessionsJudged: 0, sessionsWithoutHabit: 0,
};

type Told = Partial<Pick<WorkWeek, 'commits' | 'project'>> & { sessions?: Partial<SessionWeek> };

/** `personDays`: how many days of each week hold any record, as many as its source tells when not said. */
function yearOf(told: readonly Told[], personDays = told.map(({ commits, sessions }) => commits?.days ?? sessions?.days ?? 0)): WorkYear {
  const weeks = told.map(({ commits = null, project = null, sessions }, index): WorkWeek => ({
    firstDate: dateAt(index * 7),
    lastDate: dateAt(index * 7 + 6),
    commits,
    project,
    sessions: sessions ? { ...QUIET_SESSIONS, ...sessions } : null,
  }));
  const days = personDays.flatMap((count, week) => Array.from({ length: count }, (_, day) => ({ date: dateAt(week * 7 + day), commits: 1, agents: [], sessions: 0 })));
  return { firstDate: weeks[0]!.firstDate, lastDate: weeks.at(-1)!.lastDate, days, weeks, sessionsFromDate: null, sessionsCheckedAt: null, commitGaps: [], sessionGaps: [] };
}

const commits = (days: number, parts: number) => ({ commits: { commits: days, days, parts } });
const byId = (year: WorkYear) => Object.fromEntries(abilitiesOf(year).map((ability) => [ability.id, ability]));

describe('abilitiesOf', () => {
  it('takes the first week with three days of record as the first record, and the best from there on', () => {
    expect(byId(yearOf([commits(2, 90), commits(3, 10), commits(1, 40), commits(6, 20)])).reaching).toMatchObject({ first: 10, best: 40, ratio: 4 });
  });

  it('passes over a week in which nothing of the kind was counted, since nothing can be measured by zero', () => {
    expect(byId(yearOf([{ sessions: { days: 5 } }, { sessions: { days: 5, subagentRuns: 6 } }, { sessions: { days: 1, subagentRuns: 12 } }])).splitting).toMatchObject({ first: 6, best: 12 });
  });

  it('leaves out an ability whose source tells nothing or whose weeks are all too thin', () => {
    expect(abilitiesOf(yearOf([commits(2, 90), commits(2, 95)]))).toEqual([]);
    expect(Object.keys(byId(yearOf([commits(3, 5)])))).toEqual(['reaching']);
  });

  it('measures the project from the first week the person worked in on three days', () => {
    const project = (conceptDocuments: number | null, agentGuides: number) => ({ project: { conceptDocuments, agentGuides } });
    const told = byId(yearOf([project(50, 9), project(60, 10), project(90, 40)], [1, 3, 2]));
    expect(told.growing).toMatchObject({ first: 60, best: 90 });
    expect(told.teaching).toMatchObject({ first: 10, best: 40 });
    expect(byId(yearOf([project(null, 9)], [3])).growing).toBeUndefined();
  });

  it('measures one long conversation a week by the days of any record, since it counts on the day it began alone', () => {
    expect(byId(yearOf([{ sessions: { sessions: 1, timedSessions: 1, days: 1, longestSessionTurnMs: 20 * 3_600_000 } }], [5])).longRuns).toMatchObject({ first: 20, best: 20 });
  });

  it('takes no first long run from a week in which most conversations tell no time', () => {
    const week = (sessions: number, timedSessions: number, hours: number) => ({ sessions: { days: 4, sessions, timedSessions, longestSessionTurnMs: hours * 3_600_000 } });
    expect(byId(yearOf([week(8, 1, 0.2), week(3, 2, 40), week(25, 6, 60)])).longRuns).toMatchObject({ first: 40, best: 60 });
    expect(byId(yearOf([week(8, 1, 0.2), week(3, 0, 0)])).longRuns).toBeUndefined();
  });

  it.each([[0, 26], [1, 16], [2, 6]])('keeps the first record of conversations while Improve forgets %i days of its oldest week', (forgotten, left) => {
    const week = (subagentRuns: number) => ({ sessions: { days: 5, subagentRuns } });
    const year = { ...yearOf([left, 26, 26, 26, 26, 26].map(week)), sessionsFromDate: dateAt(forgotten) };
    expect(byId(year).splitting).toMatchObject({ first: 26, best: 26 });
  });

  it('takes the week the conversations begin in where no later one will do', () => {
    expect(byId({ ...yearOf([{ sessions: { days: 3, subagentRuns: 4 } }]), sessionsFromDate: dateAt(2) }).splitting).toMatchObject({ first: 4, best: 4 });
  });

  it('counts tool calls per message only of weeks with five typed messages', () => {
    const week = (typedMessages: number, mainToolCalls: number) => ({ sessions: { days: 3, typedMessages, mainToolCalls } });
    expect(byId(yearOf([week(4, 4000), week(5, 100), week(1, 900), week(10, 500)])).fewWords).toMatchObject({ first: 20, best: 50 });
  });

  it('puts the largest gain on the rim and a best that never moved on the first record', () => {
    const told = byId(yearOf([{ ...commits(3, 10), sessions: { days: 3, subagentRuns: 1 } }, { ...commits(3, 10), sessions: { days: 3, subagentRuns: 16 } }]));
    expect(told.splitting!.distance).toBe(1);
    expect(told.reaching!.distance).toBe(FIRST_DISTANCE);
  });

  it('keeps a small largest gain off the rim', () => {
    expect(byId(yearOf([commits(3, 10), commits(3, 20)])).reaching!.distance).toBeCloseTo(FIRST_DISTANCE + 0.68 / 3);
  });
});
