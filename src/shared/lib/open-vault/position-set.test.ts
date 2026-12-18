import { expect, it } from 'vitest';

import { isInSet, slugsInSet } from './position-set';

it('reads each digit as four places, the first in its lowest bit', () => {
  const kept = Array.from({ length: 12 }, (_, position) => isInSet('18', position));
  expect(kept.flatMap((isKept, position) => (isKept ? [position] : []))).toEqual([0, 7]);
  expect([...slugsInSet('5', [{ slug: 'a' }, { slug: 'b' }, { slug: 'c' }])]).toEqual(['a', 'c']);
  expect(slugsInSet('', [{ slug: 'a' }]).size).toBe(0);
});
