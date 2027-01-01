import { describe, expect, it } from 'vitest';

import { besidePartners, type BranchRow } from './branch-rows';
import { LABEL_AFTER_JOINT, mergeMapLayout, seatJoints, type Joint } from './merge-lines';

const row = (branch: string, standing: BranchRow['standing'] = 'clash'): BranchRow => ({ branch, path: null, agent: null, standing, baseClash: null, untried: null });
const joint = (a: string, b: string): Joint => ({ id: `${a}|${b}`, a, b });

const LABEL_WIDTH = 150;
const layoutOf = (joints: readonly Joint[], { width = 1300, quiet = [] as string[], names = [] as string[] } = {}) => {
  const rows = [...besidePartners(joints.map(({ a, b }) => [a, b])).map((branch) => row(branch)), ...quiet.map((branch) => row(branch, 'arrives'))];
  const nameWidths = new Map(rows.map(({ branch }, index) => [branch, Number(names[index] ?? 180)]));
  const layout = mergeMapLayout({ rows, joints, joined: 'conflict', width, nameWidths, labelWidths: new Map(joints.map(({ id }) => [id, LABEL_WIDTH])) });
  return { rows, ...layout };
};

describe('mergeMapLayout', () => {
  it('keeps the sheet’s heights: 56 between conflicts, 24 between the groups, 30 between the rest', () => {
    const { ys, height } = layoutOf([joint('a', 'b'), joint('b', 'c'), joint('c', 'd')], { quiet: ['e', 'f'] });
    expect(ys).toEqual([28, 84, 140, 196, 263, 293]);
    expect(height).toBe(308);
    expect(layoutOf([joint('a', 'b')]).ys).toEqual([40, 120]);
  });

  it('meets every chained pair in the first column, halfway between its rows', () => {
    const { joints } = layoutOf([joint('a', 'b'), joint('b', 'c'), joint('c', 'd')]);
    expect(joints.map(({ column, y }) => [column, y])).toEqual([[0, 56], [0, 112], [0, 168]]);
  });

  const HUB = ['p', 'q', 'r', 's'].map((partner) => joint('hub', partner));
  const ALL_OF_FIVE = ['a', 'b', 'c', 'd', 'e'].flatMap((a, index, all) => all.slice(index + 1).map((b) => joint(a, b)));

  it.each([
    ['one branch against four', HUB, 1300],
    ['one branch against four in a narrow window', HUB, 900],
    ['five that all conflict', ALL_OF_FIVE, 1300],
    ['five that all conflict beside the chat', ALL_OF_FIVE, 420],
  ])('draws no line over a label: %s', (_name, all, width) => {
    const { joints, lines, labelMaxWidth, baseX } = layoutOf(all, { width });
    expect(joints).toHaveLength(all.length);
    const labels = joints.map(({ x, y }) => ({ left: x + LABEL_AFTER_JOINT, right: x + LABEL_AFTER_JOINT + Math.min(LABEL_WIDTH, labelMaxWidth), top: y - 16, bottom: y + 16 }));
    for (const label of labels) {
      expect(label.right).toBeLessThan(baseX);
      for (const { hx, ex, sy } of lines) {
        const isLevelOver = sy > label.top && sy < label.bottom && hx > label.left;
        const bendsOver = ex > label.left && hx < label.right;
        expect(isLevelOver || bendsOver).toBe(false);
      }
      expect(labels.filter((other) => other !== label && other.left < label.right && other.right > label.left && other.top < label.bottom && other.bottom > label.top)).toEqual([]);
    }
  });

  it('gives a branch with four partners one column more, not one a partner', () => {
    expect(Math.max(...layoutOf(HUB).joints.map(({ column }) => column))).toBe(1);
  });

  it.each([true, false])('seats every pair of thirty branches, no two at one place (upright: %s)', (isUpright) => {
    const branches = Array.from({ length: 30 }, (_, index) => `branch-${index}`);
    const pairs = branches.flatMap((a, index) => branches.slice(index + 1).map((b) => joint(a, b)));
    const seats = seatJoints(branches.map((branch) => row(branch)), pairs, isUpright);
    expect(seats).toHaveLength(pairs.length);
    const taken = seats.flatMap(({ column, gap, top, bottom }) => (isUpright ? Array.from({ length: bottom - top }, (_, index) => `${column}:${top + index}`) : [`${column}:${gap}`]));
    expect(new Set(taken).size).toBe(taken.length);
    for (const { gap, top, bottom } of seats) expect(gap >= top && gap < bottom).toBe(true);
  });

  it('keeps two upright lines of one column apart', () => {
    const rows = ['a', 'b', 'c', 'd'].map((branch) => row(branch, 'arrives'));
    const seats = seatJoints(rows, [joint('a', 'c'), joint('b', 'd')], true);
    expect(new Set(seats.map(({ column }) => column)).size).toBe(2);
  });
});
