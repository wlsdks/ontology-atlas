import { expect, it } from 'vitest';

import { startedTask } from '@/shared/lib/started-work/started-work.fixture';

import { sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';
import { rowsByProject } from './rows-by-project';
import type { WorkRow } from '@/widgets/work-monitor';

const task = (key: string, repository: string): WorkRow => ({ kind: 'task', key, task: { ...startedTask, id: key, repository }, session: null, here: [] });
const keysOf = (rows: WorkRow[]) => rowsByProject(rows, '/dev/front').map(({ repository, rows: of }) => [repository, of.map(({ key }) => key)]);

it('puts a project where its first row stood, so who waits stays first, and keeps the order in it', () => {
  expect(keysOf([task('waits', '/dev/blog'), task('new', '/dev/shop'), task('old', '/dev/blog')])).toEqual([
    ['/dev/blog', ['waits', 'old']],
    ['/dev/shop', ['new']],
  ]);
});

it('counts an agent that was started elsewhere for the project in front', () => {
  const session: WorkRow = { kind: 'session', key: 's', session: { ...sessionOf(1), group: 'needsYou' } };
  expect(keysOf([session, task('a', '/dev/front')])).toEqual([['/dev/front', ['s', 'a']]]);
});
