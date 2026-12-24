import { describe, expect, it } from 'vitest';

import { cutText } from './cut-text';

describe('cutText', () => {
  it('leaves a character out rather than cutting it in half', () => {
    expect(cutText('ab🚀', 3)).toBe('ab');
    expect(cutText('ab🚀', 4)).toBe('ab🚀');
    expect(cutText('ab🚀c', 4)).toBe('ab🚀');
    expect(cutText('🚀', 0)).toBe('');
    expect(cutText('short', 9)).toBe('short');
  });
});
