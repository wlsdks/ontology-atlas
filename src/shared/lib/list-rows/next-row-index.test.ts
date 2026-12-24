import { describe, expect, it } from 'vitest';

import { nextRowIndex } from './next-row-index';

describe('the arrow keys', () => {
  it('walk a section’s rows and stop at its ends', () => {
    expect(nextRowIndex(0, 'ArrowDown', 3)).toBe(1);
    expect(nextRowIndex(2, 'ArrowDown', 3)).toBe(2);
    expect(nextRowIndex(0, 'ArrowUp', 3)).toBe(0);
    expect(nextRowIndex(1, 'End', 3)).toBe(2);
    expect(nextRowIndex(2, 'Home', 3)).toBe(0);
    expect(nextRowIndex(1, 'Enter', 3)).toBeNull();
    expect(nextRowIndex(0, 'ArrowDown', 0)).toBeNull();
  });
});
