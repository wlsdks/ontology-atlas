import { describe, expect, it } from 'vitest';

import { appWeight, foldedOf, inLines, roomOf, shownCount } from './ports-room';

const ROWS = { servers: 2, worktrees: 7, hasFold: false, common: 1, apps: [3, 9, 1] };

describe('the room of the ports list', () => {
  it('gives each worktree a row of its own while the list still fits', () => {
    // 40 of the field, 4 x 40 of strips and boxes, 80 of servers, 280 of worktrees, 32 and 96 under them.
    expect(roomOf(688, false, ROWS).columns).toBe(1);
    expect(roomOf(687, false, ROWS).columns).toBe(2);
    expect(roomOf(688, true, ROWS).columns).toBe(2);
  });

  it('names more ports only with what every row at its most leaves', () => {
    const most = 40 + 4 * 40 + 2 * 56 + 7 * 50 + 44 + 3 * 44;
    expect(roomOf(most + 21, false, ROWS).appLines).toEqual([1, 1, 1]);
    expect(roomOf(most + 22, false, ROWS).appLines).toEqual([1, 2, 1]);
    expect(roomOf(most + 400, false, ROWS).appLines).toEqual([1, 3, 1]);
  });

  it('puts the worktrees at work first and the rest behind twelve', () => {
    const { first, rest } = foldedOf(Array.from({ length: 15 }, (_, index) => index), (each) => each === 3 || each === 14);
    expect(first).toEqual([3, 14, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10]);
    expect(rest).toEqual([11, 12, 13]);
  });

  it('never counts a single port that it could name', () => {
    expect([shownCount(4, 1), shownCount(5, 1), shownCount(7, 2), shownCount(9, 2)]).toEqual([4, 3, 7, 6]);
    expect(inLines([1, 2, 3, 4, 5, 6, 7], 2)).toEqual([[1, 2, 3], [4, 5, 6, 7]]);
    expect(appWeight(2, false) * 44).toBe(66);
  });
});
