import { describe, expect, it } from 'vitest';

import { heldPositionsOf, holdPositions } from './use-organization-map-read';

describe('the positions the map holds per folder', () => {
  it('keeps no position whose x or y is not a finite number', () => {
    holdPositions('/folder', [{ slug: 'a', x: 1, y: 2 }, { slug: 'b', x: Number.NaN, y: 0 }, { slug: 'c', x: 0, y: Number.NEGATIVE_INFINITY }]);
    expect(heldPositionsOf('/folder')).toEqual([{ slug: 'a', x: 1, y: 2 }]);
  });
});
