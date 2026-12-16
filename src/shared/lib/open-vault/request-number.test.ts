import { describe, expect, it } from 'vitest';

import { nextRequestNumber } from './request-number';

describe('nextRequestNumber', () => {
  it('rises by one per kind, and one kind never moves another', () => {
    const search = nextRequestNumber('search');
    const indexFilter = nextRequestNumber('index-filter');
    const documentsFilter = nextRequestNumber('documents-filter');
    expect(nextRequestNumber('search')).toBe(search + 1);
    expect(nextRequestNumber('search')).toBe(search + 2);
    expect(nextRequestNumber('index-filter')).toBe(indexFilter + 1);
    expect(nextRequestNumber('documents-filter')).toBe(documentsFilter + 1);
    expect(nextRequestNumber('projects')).toBeGreaterThanOrEqual(1);
  });
});
