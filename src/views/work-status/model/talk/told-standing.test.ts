import { expect, it } from 'vitest';

import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { StartedTask, TaskTerminal, ToldByAgent } from '@/shared/lib/started-work/started-work-link';

import { isOfOtherAgent, toldStanding } from './told-standing';

const NOW = 1_000_000_000;
const MINUTE = 60_000;

const given = (told: Partial<ToldByAgent>, { tellsByItself = true, agent = { is: 'running' } as TaskTerminal['agent'], ...task }: { tellsByItself?: boolean; agent?: TaskTerminal['agent'] } & Partial<StartedTask> = {}): StartedTask => ({
  ...startedTask,
  startedAt: NOW - 10 * MINUTE,
  otherAgent: { id: 'copilot', name: 'GitHub Copilot', tellsByItself, opened: null },
  terminals: [{ id: 'terminal', kind: 'agent', isRunning: true, agent, told: { state: null, since: null, drewAt: NOW - 1000, ...told } }],
  ...task,
});
const LEFT = { is: 'ended', status: 1 } as const;

it('says what the agent told, and names for what it waits', () => {
  expect(toldStanding(given({ state: 'working' }), NOW)).toEqual({ is: 'works', drewAtMs: NOW - 1000 });
  expect(toldStanding(given({ state: 'done', since: 5 }), NOW)).toEqual({ is: 'done', atMs: 5 });
  expect(toldStanding(given({ state: 'waitsForSignIn', since: 5 }), NOW)).toEqual({ is: 'waits', ask: null, told: 'signIn', sinceMs: 5 });
});

it('calls silence unknown and never done', () => {
  expect(toldStanding(given({}), NOW)).toMatchObject({ is: 'untold', at: 'begins' });
  expect(toldStanding(given({}, { tellsByItself: false }), NOW)).toMatchObject({ is: 'untold', at: 'runs' });
  expect(toldStanding(given({}, { tellsByItself: false, startedAt: NOW - 5_000 }), NOW)).toMatchObject({ is: 'untold', at: 'begins' });
  const goneOnWith = { id: 'antigravity', name: 'Antigravity', tellsByItself: false, opened: { at: NOW - 5_000, hasWords: false } };
  expect(toldStanding(given({}, { otherAgent: goneOnWith }), NOW), 'an old task that was opened again just now').toMatchObject({ is: 'untold', at: 'begins' });
});

it('believes one that forgets to tell of its end only while it draws', () => {
  const still = { state: 'working', drewAt: NOW - 2 * MINUTE } as const;
  expect(toldStanding(given(still, { tellsByItself: false }), NOW)).toMatchObject({ is: 'untold', at: 'runs' });
  expect(toldStanding(given(still), NOW)).toMatchObject({ is: 'works' });
});

it('tells a program that closed at once from one that closed without a word of its end', () => {
  const startedAt = NOW - 10 * MINUTE;
  const atOnce = { drewAt: startedAt + 3_000 };
  expect(toldStanding(given(atOnce, { agent: LEFT, unsent: 'fix login' }), NOW)).toMatchObject({ is: 'untold', at: 'leftAtOnce' });
  expect(toldStanding(given(atOnce, { agent: LEFT, unsent: null }), NOW)).toMatchObject({ is: 'untold', at: 'left' });
  expect(toldStanding(given({}, { agent: { is: 'notFound' } }), NOW)).toMatchObject({ is: 'untold', at: 'leftAtOnce' });
  expect(toldStanding(given({}, { agent: LEFT, unsent: 'fix login' }), NOW)).toMatchObject({ is: 'untold', at: 'left' });
  expect(toldStanding(given({ state: 'done', since: 5 }, { agent: LEFT }), NOW)).toEqual({ is: 'done', atMs: 5 });
});

it('says nothing of Claude Code, and leaves the row to it where the other agent is gone', () => {
  expect(toldStanding(given({ state: 'done', since: 5 }, { otherAgent: null }), NOW)).toBeNull();
  expect(isOfOtherAgent(given({}), true)).toBe(true);
  expect(isOfOtherAgent(given({}, { terminals: [] }), true)).toBe(false);
  expect(isOfOtherAgent(given({}, { terminals: [] }), false)).toBe(true);
});
