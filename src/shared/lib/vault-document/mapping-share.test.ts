import { describe, expect, it } from 'vitest';

import { mappedPercent, mappingShare } from './mapping-share';

const share = (mapped: number, total: number) => mappingShare({ abilitiesTotal: total, abilitiesUncovered: total - mapped })?.percent;

describe('the share of abilities on the map', () => {
  it('reads 29 of 50 as 58%, where a float floor of 0.58 * 100 read 57%', () => {
    expect(share(29, 50)).toBe(58);
  });

  it('rounds half-up as the MCP does, so 2 of 3 reads 67% in both', () => {
    expect(share(2, 3)).toBe(67);
    expect(share(1, 3)).toBe(33);
    expect(share(1, 8)).toBe(13);
  });

  it('never reads 100% while one ability is off the map, and 100% once none is', () => {
    expect(share(999, 1000)).toBe(99);
    expect(share(1000, 1000)).toBe(100);
    expect(share(0, 7)).toBe(0);
  });

  it('says 0 for a total it cannot divide by', () => {
    expect(mappedPercent(0, 0)).toBe(0);
    expect(mappingShare({ abilitiesTotal: 0, abilitiesUncovered: 0 })).toBeNull();
  });
});
