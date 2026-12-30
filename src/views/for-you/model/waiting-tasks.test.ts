import { expect, it } from 'vitest';

import type { TaskAsk } from '@/shared/contract/task-asks';
import { startedTask } from '@/shared/lib/started-work/started-work.fixture';

import { waitingTaskRowsOf, withWaitingTasks } from './waiting-tasks';

const NOW = 1_800_000_000_000;
const asked = (what: TaskAsk['what'], task = startedTask.id): TaskAsk => ({ id: 'a', task, terminal: 't1', askedAt: new Date(NOW - 60_000).toISOString(), elsewhere: null, what });
const write = asked({ kind: 'write', file: 'a.md', text: '', others: [] });

it('lists a task of the open project whose agent asks, also where a folder inside the project is open', () => {
  for (const root of [startedTask.repository, `${startedTask.repository}/docs/ontology`, startedTask.folder]) {
    expect(waitingTaskRowsOf([write], [startedTask], root, NOW)).toMatchObject([{ path: startedTask.folder, branch: startedTask.branch, state: 'approval', firstSeenMs: NOW - 60_000 }]);
  }
  expect(waitingTaskRowsOf([asked({ kind: 'plan', plan: 'long' })], [startedTask], startedTask.repository, NOW)).toMatchObject([{ state: 'answer' }]);
});

it('leaves out another project, also one whose name only begins the same, and a task that asks nothing', () => {
  expect(waitingTaskRowsOf([write], [startedTask], `${startedTask.repository}-api`, NOW)).toEqual([]);
  expect(waitingTaskRowsOf([], [startedTask], startedTask.repository, NOW)).toEqual([]);
});

it('adds only the tasks the session list does not have', () => {
  const [waiting] = waitingTaskRowsOf([write], [startedTask], startedTask.repository, NOW);
  const listed = [{ ...waiting!, worktreeId: 'w', state: 'answer' as const }];
  expect(withWaitingTasks(listed, [waiting!])).toBe(listed);
  expect(withWaitingTasks([], [waiting!])).toEqual([waiting]);
});
