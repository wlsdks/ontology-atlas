import { describe, expect, it } from 'vitest';

import { loadFraction, loopTier, splitToolFilter } from './loop-layout';

describe('loop layout', () => {
  it('picks the composition from the slot width in rem', () => {
    expect(loopTier(390, 16)).toBe('stack');
    expect(loopTier(896, 16)).toBe('compact');
    expect(loopTier(1368, 16)).toBe('regular');
    expect(loopTier(2256, 16)).toBe('wide');
    expect(loopTier(1368, 32)).toBe('stack');
  });

  it('changes composition exactly at 45, 72 and 115 rem', () => {
    expect([loopTier(719, 16), loopTier(720, 16)]).toEqual(['stack', 'compact']);
    expect([loopTier(1151, 16), loopTier(1152, 16)]).toEqual(['compact', 'regular']);
    expect([loopTier(1839, 16), loopTier(1840, 16)]).toEqual(['regular', 'wide']);
  });

  it('folds the tool filter only when narrow and only past one hidden tool', () => {
    const tools = ['claude-code', 'codex', 'cursor', 'gemini'];
    expect(splitToolFilter(tools, 'compact')).toEqual({ shown: ['claude-code', 'codex'], folded: ['cursor', 'gemini'] });
    expect(splitToolFilter(tools, 'regular')).toEqual({ shown: tools, folded: [] });
    expect(splitToolFilter(tools.slice(0, 3), 'compact').folded).toEqual([]);
  });

  it('puts a session read on the cap scale, clamped', () => {
    expect(loadFraction(16_384, 32_768)).toBe(0.5);
    expect(loadFraction(65_536, 32_768)).toBe(1);
    expect(loadFraction(10, 0)).toBe(1);
  });
});
