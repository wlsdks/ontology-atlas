import { describe, expect, it } from 'vitest';

import { wayCardSide } from './way-card-side';

const free = { left: 300, top: 0, right: 1400, bottom: 850 };

describe('where the way card docks', () => {
  it('docks at the bottom when the way stands high, and at the top when it stands low', () => {
    expect(wayCardSide(free, { left: 600, top: 80, right: 900, bottom: 300 }, 160)).toBe('bottom');
    expect(wayCardSide(free, { left: 600, top: 500, right: 900, bottom: 760 }, 160)).toBe('top');
  });

  it('takes the side that covers less of a way too tall for either, and the top with no way drawn', () => {
    expect(wayCardSide(free, { left: 600, top: 60, right: 900, bottom: 800 }, 160)).toBe('top');
    expect(wayCardSide(free, { left: 600, top: 20, right: 900, bottom: 760 }, 160)).toBe('bottom');
    expect(wayCardSide(free, null, 160)).toBe('top');
  });
});
