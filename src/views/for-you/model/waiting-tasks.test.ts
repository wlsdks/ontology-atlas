import { expect, it } from 'vitest';

import type { TaskAsk } from '@/shared/contract/task-asks';
import { startedTask } from '@/shared/lib/started-work/started-work.fixture';

import { forYouRowKey } from './for-you-row';
import { waitingTaskRowsOf, withWaitingTasks } from './waiting-tasks';

const NOW = 1_800_000_000_000;
const asked = (what: TaskAsk['what'], task = startedTask.id): TaskAsk => ({ id: 'a', task, terminal: 't1', askedAt: new Date(NOW - 60_000).toISOString(), elsewhere: null, what });
const write = asked({ kind: 'write', file: 'a.md', text: '', others: [] });

it('lists a task of the open project whose agent asks, also where a folder inside the project is open', () => {
  for (const root of [startedTask.repository, `${startedTask.repository}/docs/ontology`, startedTask.folder]) {
    expect(waitingTaskRowsOf([write], [startedTask], [root], NOW)).toMatchObject([{ path: startedTask.folder, branch: startedTask.branch, state: 'approval', firstSeenMs: NOW - 60_000 }]);
  }
  expect(waitingTaskRowsOf([asked({ kind: 'plan', plan: 'long' })], [startedTask], [startedTask.repository], NOW)).toMatchObject([{ state: 'answer' }]);
});

it('names the project of a task that is of neither folder, and leaves out a task that asks nothing', () => {
  expect(waitingTaskRowsOf([write], [startedTask], [`${startedTask.repository}-api`], NOW)).toMatchObject([{ path: startedTask.folder, project: 'shop' }]);
  expect(waitingTaskRowsOf([write], [startedTask], ['/map', startedTask.repository], NOW)[0], 'a task of either folder').not.toHaveProperty('project');
  expect(waitingTaskRowsOf([], [startedTask], [startedTask.repository], NOW)).toEqual([]);
});

it('says what the agent asks in one line', () => {
  const asksOf = (what: TaskAsk['what']) => waitingTaskRowsOf([asked(what)], [startedTask], [startedTask.repository], NOW)[0]!.asks;
  expect(asksOf({ kind: 'write', file: 'src/a.md', text: '', others: [] })).toBe('src/a.md');
  expect(asksOf({ kind: 'command', command: '\npnpm test\npnpm build', description: null, inBackground: false, limitMs: null, others: [] })).toBe('pnpm test');
  expect(asksOf({ kind: 'plan', plan: '# Two steps\n1. a' })).toBe('Two steps');
  expect(asksOf({ kind: 'choice', questions: [{ text: 'Which cart?', takesSeveral: false, options: [] }] })).toBe('Which cart?');
});

it('adds only the tasks the session list does not have', () => {
  const [waiting] = waitingTaskRowsOf([write], [startedTask], [startedTask.repository], NOW);
  const listed = [{ ...waiting!, worktreeId: 'w', state: 'answer' as const }];
  expect(withWaitingTasks(listed, [waiting!])).toEqual(listed);
  expect(withWaitingTasks(listed, [])).toBe(listed);
  expect(withWaitingTasks([], [waiting!])).toEqual([waiting]);
});

it('keeps the row and the age of a waiting task once the session list has it too', () => {
  const [waiting] = waitingTaskRowsOf([write], [startedTask], [startedTask.repository], NOW);
  const [merged] = withWaitingTasks([{ ...waiting!, worktreeId: 'w', firstSeenMs: NOW }], [waiting!]);
  expect(merged!.firstSeenMs).toBe(NOW - 60_000);
  expect(forYouRowKey(merged!)).toBe(forYouRowKey(waiting!));
});
