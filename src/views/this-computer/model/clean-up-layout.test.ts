import { describe, expect, it } from 'vitest';

import { cleanUpLayoutOf, type Tile } from './clean-up-layout';
import type { CleanUpRow, CleanUpRows } from './clean-up-rows';

const row = (id: string, gb: number): CleanUpRow => ({ id, planKey: null, name: id, path: `/${id}`, bytes: gb * 1_000_000_000, line: null, server: null });
const rowsOf = (patch: Partial<CleanUpRows>): CleanUpRows => ({ merged: [], branches: [], cache: [], kept: [], ...patch });
const keptRows = (count: number) => Array.from({ length: count }, (_, index) => row(`kept-${index}`, 1));
const SHEET = { width: 1388, height: 865, isMeasuring: false, isUnfolded: false };
const GAP = 4;

/** The lines a browser breaks these tiles into. */
function linesOf(tiles: readonly { width: number }[], width: number) {
  const lines: number[] = [];
  for (const tile of tiles) {
    const last = lines.at(-1);
    if (last !== undefined && last + GAP + tile.width <= width) lines[lines.length - 1] = last + GAP + tile.width;
    else lines.push(tile.width);
  }
  return lines;
}
const bars = (tiles: readonly Tile[]) => tiles.flatMap((tile) => (tile.kind === 'row' ? [[tile.row.id, tile.barWidth] as const] : []));

describe('one scale and shared lines', () => {
  it('draws a GB as wide in every group, and never under 28', () => {
    const { merged, cache } = cleanUpLayoutOf(rowsOf({ merged: [row('a', 60)], cache: [row('b', 30), row('c', 1)] }), SHEET);
    const width = new Map([...bars(merged), ...bars(cache)]);
    expect(width.get('a')).toBeCloseTo(2 * width.get('b')!, 5);
    expect(width.get('c')).toBe(28);
  });

  it('shortens the bars by at most a fifth to save a line', () => {
    const full = SHEET.width - 208 - 16;
    const [[, largest]] = bars(cleanUpLayoutOf(rowsOf({ cache: [row('a', 42), row('b', 20), row('c', 19)] }), SHEET).cache) as [[string, number]];
    expect(largest).toBeLessThan(full);
    expect(largest).toBeGreaterThanOrEqual(full * 0.8 - 0.001);
  });

  it.each([904, 1160, 1388, 1796])('fills each line of a sheet %i wide and breaks none', (width) => {
    const { cache, kept } = cleanUpLayoutOf(rowsOf({ cache: [42, 36, 17, 12, 1].map((gb) => row(`w-${gb}`, gb)), kept: keptRows(6) }), { ...SHEET, width });
    for (const tiles of [cache, kept]) for (const line of linesOf(tiles, width)) expect(width - line).toBeLessThan(0.1);
  });
});

describe('heights', () => {
  const some = rowsOf({ cache: [row('a', 42), row('b', 36)], kept: keptRows(3) });

  it('never go under their least', () => {
    const { diskHeight, rowHeight, keptHeight, groupGap } = cleanUpLayoutOf(some, { ...SHEET, height: 300 });
    expect([diskHeight, rowHeight, keptHeight, groupGap]).toEqual([48, 56, 56, 16]);
  });

  it.each([530, 560, 600])('fill a sheet %i high down to the rule', (height) => {
    const { diskHeight, rowHeight, keptHeight, groupGap, barHeight, isShort } = cleanUpLayoutOf(some, { ...SHEET, height });
    expect(isShort).toBe(false);
    const HEADER = 20 + 40 + 8;
    const HEADINGS = 2 * 36;
    const RULE = 28 + 20;
    const foot = HEADER + diskHeight + 24 + 1 + 16 + HEADINGS + 2 * rowHeight + GAP + groupGap + keptHeight;
    expect(height - RULE - foot).toBeGreaterThanOrEqual(40);
    expect(height - RULE - foot).toBeLessThan(80);
    expect(barHeight).toBeLessThanOrEqual(60);
  });
});

describe('a page with few lines on a high sheet', () => {
  const lone = rowsOf({ cache: [row('a', 1)], kept: keptRows(3) });

  it('keeps its tiles low, and ends where they end', () => {
    const { rowHeight, keptHeight, diskHeight, isShort } = cleanUpLayoutOf(lone, SHEET);
    expect([rowHeight, keptHeight, diskHeight, isShort]).toEqual([96, 76, 80, true]);
  });

  it('does the same while it is measured', () => {
    expect(cleanUpLayoutOf(lone, { ...SHEET, isMeasuring: true })).toMatchObject({ keptHeight: 76, isShort: true });
  });
});

describe('the kept worktrees', () => {
  const many = rowsOf({ cache: [42, 40, 38, 36, 34].map((gb) => row(`w-${gb}`, gb)), kept: keptRows(9) });

  it('give all but one line away while the rows are low, and come back at a press', () => {
    const folded = cleanUpLayoutOf(many, { ...SHEET, height: 700 });
    expect(folded.kept.map(({ of }) => of === 'toggle')).toEqual([false, false, false, true]);
    expect(folded.keptBehind).toBe(6);
    expect(cleanUpLayoutOf(many, { ...SHEET, height: 700, isUnfolded: true }).kept).toHaveLength(10);
  });

  it('spread evenly over their lines', () => {
    const { kept } = cleanUpLayoutOf(rowsOf({ cache: [row('a', 9)], kept: keptRows(6) }), { ...SHEET, height: 1100 });
    expect(new Set(kept.map(({ width }) => width)).size).toBe(1);
  });
});

describe('a page on which nothing is drawn as a bar', () => {
  const small = (count: number) => Array.from({ length: count }, (_, index) => row(`small-${index}`, 0.5));

  it('has low lines, and spreads its tiles evenly over them', () => {
    const { kept, keptHeight, isShort } = cleanUpLayoutOf(rowsOf({ kept: small(7) }), SHEET);
    expect([isShort, keptHeight]).toEqual([true, 56]);
    const [first, last] = [kept[0]!.width, kept[6]!.width];
    expect(kept.map(({ width }) => width)).toEqual([first, first, first, first, last, last, last]);
    expect(4 * first + 3 * GAP).toBeCloseTo(3 * last + 2 * GAP, 0);
  });

  it('spreads small merged worktrees the same, with the branches on their own line', () => {
    const { merged, rowHeight } = cleanUpLayoutOf(rowsOf({ merged: small(5), branches: [{ planKey: 'branch:a', name: 'a' }] }), SHEET);
    expect(rowHeight).toBe(56);
    for (const line of linesOf(merged, SHEET.width)) expect(SHEET.width - line).toBeLessThan(0.1);
    expect(merged.at(-1)).toMatchObject({ kind: 'branches', width: SHEET.width });
  });

  it('is no page with one bar, nor one that is still measured', () => {
    expect(cleanUpLayoutOf(rowsOf({ kept: [...small(6), row('large', 4)] }), SHEET).rowHeight).toBe(96);
    expect(cleanUpLayoutOf(rowsOf({ kept: small(7) }), { ...SHEET, isMeasuring: true }).keptHeight).toBe(76);
  });
});

it('says how many branches found no room', () => {
  const branches = Array.from({ length: 20 }, (_, index) => ({ planKey: `branch:${index}`, name: `feat/a-long-branch-name-${index}` }));
  const [tile] = cleanUpLayoutOf(rowsOf({ branches }), SHEET).merged;
  expect(tile).toMatchObject({ kind: 'branches' });
  if (tile?.kind === 'branches') expect(tile.shown.length + tile.more).toBe(20);
});
