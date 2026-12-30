import { describe, expect, it } from 'vitest';

import { appWeight, foldedOf, inLines, roomOf, shownCount } from './ports-room';

const ROWS = { servers: 2, worktrees: 7, hasFold: false, common: 1, apps: [3, 9, 1] };

describe('the room of the ports list', () => {
  const list = (height: number) => ({ width: 1196, height });

  it('gives a few worktrees a row each while that fits, and pairs six', () => {
    const few = { ...ROWS, worktrees: 5 };
    // 40 of the field, 4 x 52 of strips and boxes, 80 of servers, 200 of worktrees, 32 and 96 under them.
    expect(roomOf(list(656), false, few).columns).toBe(1);
    expect(roomOf(list(655), false, few).columns).toBe(2);
    expect(roomOf(list(800), false, { ...ROWS, worktrees: 6 }).columns).toBe(2);
  });

  it('keeps many in one column where pairs would leave more of the list bare', () => {
    expect(roomOf(list(942), false, { servers: 1, worktrees: 12, hasFold: true, common: 1, apps: [] }).columns).toBe(1);
    expect(roomOf(list(942), false, { servers: 5, worktrees: 12, hasFold: true, common: 2, apps: [3, 9, 1, 1] }).columns).toBe(2);
  });

  it('never pairs worktrees where a port would lie on the next name', () => {
    const rows = { ...ROWS, worktrees: 8 };
    expect(roomOf({ width: 659, height: 400 }, true, rows).columns).toBe(1);
    expect(roomOf({ width: 660, height: 400 }, true, rows).columns).toBe(2);
  });

  it('names more ports only with what every row and strip at its most leaves', () => {
    const rows = { ...ROWS, worktrees: 3 };
    const most = 40 + 4 * 68 + 2 * 56 + 3 * 50 + 44 + 3 * 44;
    expect(roomOf(list(most + 21), false, rows).appLines).toEqual([1, 1, 1]);
    expect(roomOf(list(most + 22), false, rows).appLines).toEqual([1, 2, 1]);
    expect(roomOf(list(most + 400), false, rows).appLines).toEqual([1, 3, 1]);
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
