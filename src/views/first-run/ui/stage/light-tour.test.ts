import { describe, expect, it } from 'vitest';

import { LIGHT_TOUR_HOPS, lightTour } from './light-tour';

describe('lightTour', () => {
  it('runs in along one branch, through the hub, and out along the deepest other', () => {
    expect(lightTour(0, [[1, 2], [], [3], []], [1, 2])).toEqual([1, 0, 2, 3]);
  });

  it('runs down one branch when the folder has no project, and is empty for one concept', () => {
    expect(lightTour(null, [[1], [2], []], [0])).toEqual([0, 1, 2]);
    expect(lightTour(0, [[]], [])).toEqual([]);
  });

  it('ends its walk on a damaged tree whose children loop back', () => {
    expect(lightTour(null, [[1], [2], [1]], [0]).length).toBeLessThanOrEqual(LIGHT_TOUR_HOPS + 1);
    expect(lightTour(0, [[1], [2], [1]], [1]).length).toBeLessThanOrEqual(LIGHT_TOUR_HOPS + 1);
  });
});
