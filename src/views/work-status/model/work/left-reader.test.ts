import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createLeftReader, type LeftQuestion } from './left-reader';
import type { LeftOfTask } from './left-to-do';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const LEFT: LeftOfTask = { trees: [], base: 'main' };
const of = (repository: string, sign = 'a', tasks = ['one']): LeftQuestion => ({ repository, signs: [sign], tasks: tasks.map((id) => ({ id: `${repository} ${id}`, folder: `/${id}`, hasAgent: false })) });
const whole = ({ tasks }: LeftQuestion) => new Map(tasks.map(({ id }) => [id, LEFT]));

it('asks about one project at a time, and once for each sign', async () => {
  let under = 0;
  const read = vi.fn(async (question: LeftQuestion) => {
    expect((under += 1)).toBe(1);
    await Promise.resolve();
    under -= 1;
    return whole(question);
  });
  const reader = createLeftReader(read);
  reader.want([of('a'), of('b')]);
  reader.want([of('a'), of('b')]);
  await vi.runAllTimersAsync();
  expect(read.mock.calls.map(([{ repository }]) => repository)).toEqual(['a', 'b']);
  reader.want([of('a'), of('b', 'turned')]);
  await vi.runAllTimersAsync();
  expect(read.mock.calls.map(([{ repository }]) => repository)).toEqual(['a', 'b', 'b']);
});

it('tries again what Git was late for, five times at most, and keeps what was read before', async () => {
  const read = vi.fn(async (_: LeftQuestion): Promise<Map<string, LeftOfTask>> => new Map([['a one', LEFT]]));
  const reader = createLeftReader(read);
  reader.want([of('a', 'x', ['one', 'late'])]);
  await vi.runAllTimersAsync();
  expect(read).toHaveBeenCalledTimes(5);
  read.mockResolvedValue(new Map());
  reader.want([of('a', 'y')]);
  await vi.advanceTimersByTimeAsync(0);
  expect(reader.read().get('a one')).toBe(LEFT);
});

it('asks nothing once stopped, and all of it anew when wanted again', async () => {
  const read = vi.fn(async (question: LeftQuestion) => whole(question));
  const reader = createLeftReader(read);
  reader.want([of('a')]);
  await vi.runAllTimersAsync();
  reader.stop();
  await vi.runAllTimersAsync();
  expect(read).toHaveBeenCalledTimes(1);
  reader.want([of('a')]);
  await vi.runAllTimersAsync();
  expect(read).toHaveBeenCalledTimes(2);
});
