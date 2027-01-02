import { expect, it } from 'vitest';

import type { AgentStanding } from '@/shared/contract/task-asks';
import { startedTask } from '@/shared/lib/started-work/started-work.fixture';

import { goingOnOf, type RunsNow } from './going-on';
import { claude, endedClaude, shell } from './work-desk.fixture';

const NOTHING: RunsNow = { tasks: [], idle: new Set(), standings: {}, asks: [], inProjects: [] };
const task = (id: string, terminals: typeof startedTask.terminals) => ({ ...startedTask, id, name: id, terminals });
const stands = (terminal: string, how: AgentStanding['stands']): AgentStanding => ({ task: 'x', terminal, hears: 'yes', stands: how, turnEndedAt: null }) as AgentStanding;
const agent = (id: string) => ({ ...claude, id });

it('names who waits for the person first, then who works, then who rests', () => {
  const rows = goingOnOf({
    ...NOTHING,
    tasks: [task('rests', [agent('1')]), task('works', [agent('2')]), task('asks', [agent('3')]), task('unheard', [agent('4')])],
    standings: { 1: stands('1', 'no-turn'), 2: stands('2', 'works'), 3: stands('3', 'works') },
    asks: [{ terminal: '3', askedAt: '2027-01-02T10:00:00Z' }] as never,
  });
  expect(rows.map(({ key, stands: how }) => [key, how])).toEqual([['asks', 'waits'], ['works', 'works'], ['unheard', 'runs'], ['rests', 'rests']]);
  expect(rows[0]!.waitsSinceMs).toBe(Date.parse('2027-01-02T10:00:00Z'));
});

it('says of no agent whose turn is over that it works', () => {
  const over = ['answered', 'stopped', 'failed', 'unknown'] as const;
  const rows = goingOnOf({ ...NOTHING, tasks: over.map((how) => task(how, [agent(how)])), standings: Object.fromEntries(over.map((how) => [how, stands(how, how)])) });
  expect(rows.map(({ stands: how }) => how)).toEqual(over.map(() => 'rests'));
});

it('counts a terminal without an agent only while something runs in it', () => {
  const tasks = [task('left', [endedClaude]), task('typed', [shell])];
  const keys = (idle: string[]) => goingOnOf({ ...NOTHING, tasks, idle: new Set(idle) }).map(({ key }) => key);
  expect(keys([])).toEqual(['left', 'typed']);
  expect(keys([shell.id, endedClaude.id])).toEqual([]);
});
