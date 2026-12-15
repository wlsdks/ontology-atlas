import { describe, expect, it } from 'vitest';

import { nextRequestNumber } from './request-number';

describe('nextRequestNumber', () => {
  it('rises by one per kind, and one kind never moves another', () => {
    const search = nextRequestNumber('search');
    const filter = nextRequestNumber('name-filter');
    expect(nextRequestNumber('search')).toBe(search + 1);
    expect(nextRequestNumber('search')).toBe(search + 2);
    expect(nextRequestNumber('name-filter')).toBe(filter + 1);
    expect(nextRequestNumber('projects')).toBeGreaterThanOrEqual(1);
  });
});
