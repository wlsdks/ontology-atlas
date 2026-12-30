import { expect, it } from 'vitest';

import { startedTask } from '@/shared/lib/started-work/started-work.fixture';

import { tasksByFolder } from './started-tasks';

const at = (folder: string, more: Partial<typeof startedTask>) => ({ ...startedTask, id: `${folder}-${more.name}`, folder, ...more });

it('calls a folder by the name the person gave its task, else by what they first typed, else by its branch', () => {
  const names = tasksByFolder([
    at('/w/a', { name: 'Refund mail', title: 'put the order number in the mail' }),
    at('/w/b', { name: null, title: 'fix login' }),
    at('/w/c', { name: null, title: '', branch: 'atlas/tidy-imports' }),
  ]);
  expect([...names].map(([folder, { name }]) => [folder, name])).toEqual([['/w/a', 'Refund mail'], ['/w/b', 'fix login'], ['/w/c', 'tidy imports']]);
});

it('takes the task whose agent runs where two were started in one folder', () => {
  const ended = at('/w/a', { name: 'Ended', terminals: [] });
  const running = at('/w/a', { name: 'Running' });
  for (const tasks of [[ended, running], [running, ended]]) expect(tasksByFolder(tasks).get('/w/a')).toEqual({ id: running.id, name: 'Running' });
});
