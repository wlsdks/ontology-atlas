import { expect, it, vi } from 'vitest';

import { typedInOrder } from './typed-in-order';

it('sends one text at a time and joins what was typed meanwhile', async () => {
  const arrivals: Array<() => void> = [];
  const write = vi.fn((_text: string) => new Promise<void>((resolve) => arrivals.push(resolve)));
  const type = typedInOrder(write, () => {});
  for (const letter of 'abc') type(letter);
  expect(write.mock.calls).toEqual([['a']]);
  arrivals.shift()!();
  await vi.waitFor(() => expect(write.mock.calls).toEqual([['a'], ['bc']]));
});

it('says that a text did not arrive, goes on, and takes the word back when one does', async () => {
  const results: unknown[] = [];
  const write = vi.fn().mockRejectedValueOnce('gone').mockResolvedValue(undefined);
  const type = typedInOrder(write, (problem) => results.push(problem));
  type('a');
  type('b');
  await vi.waitFor(() => expect(results).toEqual(['gone', null]));
});
