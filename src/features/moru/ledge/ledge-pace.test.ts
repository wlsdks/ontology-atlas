import { expect, it } from 'vitest';

import { walkMs } from './ledge-pace';

it('walks a whole year within a second, and the next week in less than a quarter of one', () => {
  expect(walkMs(-1170)).toBe(1000);
  expect(walkMs(23)).toBeLessThan(250);
});
