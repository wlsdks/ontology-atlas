import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { oneAtATime } from './one-at-a-time';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('reads at once, and once more for all that came meanwhile', async () => {
  const read = vi.fn(async () => undefined);
  const ask = oneAtATime(read);
  ask();
  expect(read).toHaveBeenCalledOnce();
  for (let report = 0; report < 50; report += 1) ask();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(read).toHaveBeenCalledTimes(2);
  ask();
  expect(read).toHaveBeenCalledTimes(3);
});
