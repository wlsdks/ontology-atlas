import { describe, expect, it } from 'vitest';

import { tabsThatFit } from './tabs-that-fit';

const row = { widths: [100, 100, 100, 100], gapPx: 2, morePx: 60 };

describe('tabsThatFit', () => {
  it('shows every tab where the row has room, to the last pixel', () => {
    expect(tabsThatFit({ ...row, openIndex: 0, roomPx: 406 })).toEqual([0, 1, 2, 3]);
  });

  it('leaves room for the press that holds the others', () => {
    expect(tabsThatFit({ ...row, openIndex: 0, roomPx: 405 })).toEqual([0, 1, 2]);
    expect(tabsThatFit({ ...row, openIndex: 0, roomPx: 365 })).toEqual([0, 1]);
  });

  it('keeps the open tab in the row wherever it is', () => {
    expect(tabsThatFit({ ...row, openIndex: 3, roomPx: 300 })).toEqual([0, 3]);
    expect(tabsThatFit({ ...row, openIndex: 3, roomPx: 10 })).toEqual([3]);
  });
});
