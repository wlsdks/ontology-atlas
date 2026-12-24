import { isMainThread } from 'node:worker_threads';

import { expect, it } from 'vitest';

it(`reads the clock in UTC in a ${isMainThread ? 'child process' : 'worker thread'}`, () => {
  expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('UTC');
  expect(new Date(Date.UTC(2026, 11, 14, 9, 14)).getHours()).toBe(9);
});
