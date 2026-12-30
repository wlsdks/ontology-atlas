import { expect, it } from 'vitest';

import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { WorkRow } from '@/widgets/work-monitor';

import { inOwnOrder, projectGroupsOf } from './project-groups';

const taskIn = (repository: string, key: string): WorkRow => ({ kind: 'task', key, task: { ...startedTask, id: key, repository }, session: null, here: [] });
const nameOf = (path: string) => path.split('/').at(-1)!;

it('keeps the order of the open projects whoever waits, and puts what belongs to none of them last', () => {
  const open = [{ path: '/code/blog/atlas', name: 'blog' }, { path: '/code/shop', name: 'shop' }, { path: '/code/empty', name: 'empty' }];
  const groups = projectGroupsOf([taskIn('/code/shop', 'a'), taskIn('/code/closed', 'b'), taskIn('/code/blog', 'c'), taskIn('/code/shop', 'd')], open, () => '/code/shop', nameOf);
  expect(groups.map(({ name, isOpen, rows }) => [name, isOpen, rows.map(({ key }) => key)])).toEqual([
    ['blog', true, ['c']],
    ['shop', true, ['a', 'd']],
    ['empty', true, []],
    ['closed', false, ['b']],
  ]);
});

it('stands in the order the person gave, and one they never moved after those', () => {
  const group = (path: string) => ({ path, name: path, isOpen: true, rows: [] });
  const order = (own: string[]) => inOwnOrder(['a', 'b', 'c', 'd'].map(group), own).map(({ path }) => path);
  expect(order(['c', 'gone', 'a'])).toEqual(['c', 'a', 'b', 'd']);
  expect(order([])).toEqual(['a', 'b', 'c', 'd']);
});
