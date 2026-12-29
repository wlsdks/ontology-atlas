import { expect, it } from 'vitest';

import { startedTask } from '@/shared/lib/started-work/started-work.fixture';

import { taskNamesByFolder } from './started-task-names';

const at = (folder: string, more: Partial<typeof startedTask>) => ({ ...startedTask, id: `${folder}-${more.name}`, folder, ...more });

it('calls a folder by the name the person gave its task, else by what they first typed, else by its branch', () => {
  const names = taskNamesByFolder([
    at('/w/a', { name: 'Refund mail', title: 'put the order number in the mail' }),
    at('/w/b', { name: null, title: 'fix login' }),
    at('/w/c', { name: null, title: '', branch: 'atlas/tidy-imports' }),
  ]);
  expect([...names]).toEqual([['/w/a', 'Refund mail'], ['/w/b', 'fix login'], ['/w/c', 'tidy imports']]);
});

it('takes the task whose agent runs where two were started in one folder', () => {
  const ended = at('/w/a', { name: 'Ended', terminals: [] });
  const running = at('/w/a', { name: 'Running' });
  for (const tasks of [[ended, running], [running, ended]]) expect(taskNamesByFolder(tasks).get('/w/a')).toBe('Running');
});
