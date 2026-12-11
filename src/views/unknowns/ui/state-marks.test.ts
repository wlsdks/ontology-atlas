import { describe, expect, it } from 'vitest';

import { FIGURE_SHAPE } from './state-marks';

describe('FIGURE_SHAPE', () => {
  it('gives each figure its own shape, and leaves the check to settled lines', () => {
    expect(new Set(Object.values(FIGURE_SHAPE)).size).toBe(Object.keys(FIGURE_SHAPE).length);
    expect(Object.values(FIGURE_SHAPE)).not.toContain('check');
  });
});
