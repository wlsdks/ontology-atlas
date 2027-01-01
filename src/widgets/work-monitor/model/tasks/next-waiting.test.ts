import { expect, it } from 'vitest';

import { nextWaitingTask } from './next-waiting';

const asks = ['a', 'b', 'a', 'c'].map((task) => ({ task }));

it('goes through every task that asks once, in turn, and begins with the first from anywhere else', () => {
  expect(nextWaitingTask(asks, null)).toBe('a');
  expect(nextWaitingTask(asks, 'works')).toBe('a');
  expect(['a', 'b', 'c'].map((onShow) => nextWaitingTask(asks, onShow))).toEqual(['b', 'c', 'a']);
  expect(nextWaitingTask([{ task: 'a' }], 'a')).toBe('a');
  expect(nextWaitingTask([], 'a')).toBeNull();
});
