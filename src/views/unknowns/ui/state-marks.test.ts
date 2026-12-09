import { describe, expect, it } from 'vitest';

import { FIGURE_SHAPE } from './state-marks';

describe('FIGURE_SHAPE', () => {
  it('gives each figure its own shape: hollow, half, diamond; the check stays for settled lines', () => {
    expect(FIGURE_SHAPE).toEqual({ unread: 'hollow', needsRun: 'half', forYou: 'diamond' });
    expect(new Set(Object.values(FIGURE_SHAPE)).size).toBe(3);
    expect(Object.values(FIGURE_SHAPE)).not.toContain('check');
  });
});
