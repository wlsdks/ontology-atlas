import { expect, it } from 'vitest';

import { startedTask } from '@/shared/lib/started-work/started-work.fixture';

import { isKeptInList, ofTasksThere, withKept } from './tasks-kept-in-list';

const other = { ...startedTask, id: 'other', session: 'other-session' };

it('keeps a task through a restart of Atlas, which names it by its conversation', () => {
  const kept = withKept([], startedTask, true);
  expect(isKeptInList(kept, { ...startedTask, id: startedTask.session })).toBe(true);
  expect(isKeptInList(kept, other)).toBe(false);
  expect(withKept(kept, { ...startedTask, id: startedTask.session }, false).includes(startedTask.session)).toBe(false);
});

it('drops the tasks that are gone and leaves a list without any as it is', () => {
  const kept = withKept(withKept([], startedTask, true), other, true);
  expect(ofTasksThere(kept, [startedTask, other])).toBe(kept);
  expect(ofTasksThere(kept, [other])).toEqual(['other', 'other-session']);
});
