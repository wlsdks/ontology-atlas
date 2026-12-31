import { expect, it } from 'vitest';

import type { CleanUpRow, CleanUpRows } from './clean-up-rows';
import { countingScaleOf, drawnParts } from './clean-up-sizes';
import { waitingRowsOf } from './clean-up-waiting';

const GB = 1_000_000_000;
const row = (id: string, patch: Partial<CleanUpRow> = {}): CleanUpRow => ({
  id, planKey: null, name: id, path: `/${id}`, bytes: undefined, parts: null, line: { kind: 'inBase' }, branch: id, lastCommitAtMs: null, isMerged: false, server: null, ...patch,
});
const rowsOf = (patch: Partial<CleanUpRows>): CleanUpRows => ({ merged: [], branches: [], cache: [], kept: [], others: [], readingId: null, ...patch });

it('gives an amount only to a row that grows no more', () => {
  const counted = [{ worktreeId: 'done', heldBytes: 3 * GB, isWhole: true }, { worktreeId: 'growing', heldBytes: 5 * GB, isWhole: false }];
  const { kept } = waitingRowsOf(rowsOf({ kept: [row('done'), row('growing'), row('waiting')] }), { order: ['done', 'growing', 'waiting'], counted, isPlanTold: false });
  expect(kept.map(({ bytes, parts }) => [bytes, parts?.restBytes])).toEqual([[3 * GB, 3 * GB], [undefined, 5 * GB], [undefined, undefined]]);
});

it('says of no row that it goes while the plan is awaited, and draws it as long as it will be', () => {
  const parts = { cacheBytes: 4 * GB, stayingCacheBytes: 0, nodeModulesBytes: GB, restBytes: GB };
  const waiting = waitingRowsOf(rowsOf({ cache: [row('built', { bytes: 4 * GB, parts })], readingId: 'read' }), { order: [], counted: [], isPlanTold: false });
  expect([waiting.cache, waiting.merged]).toEqual([[], []]);
  expect(waiting.kept[0]).toMatchObject({ bytes: 6 * GB, parts: { cacheBytes: 0, restBytes: 6 * GB }, line: null });
});

it('lengthens a bar with every byte that is counted, and never past its lane', () => {
  const lengthAt = (gb: number) => {
    const [one] = waitingRowsOf(rowsOf({ kept: [row('one')] }), { order: [], counted: [{ worktreeId: 'one', heldBytes: gb * GB, isWhole: false }], isPlanTold: false }).kept;
    return drawnParts(one!, countingScaleOf(one!, 500), false)[0]!.width;
  };
  const lengths = [1, 19, 31, 33, 47, 65, 300, 4_000].map(lengthAt);
  expect(lengths).toEqual([...lengths].sort((a, b) => a - b));
  expect(new Set(lengths).size).toBe(lengths.length);
  expect(lengths.at(-1)).toBeLessThan(500);
});

it('keeps each row at its place as its size and the plan move it to another group', () => {
  const order = ['first', 'second', 'third'];
  const moved = rowsOf({ merged: [row('third')], cache: [row('second')], kept: [row('first')] });
  expect(waitingRowsOf(moved, { order, counted: [], isPlanTold: true }).kept.map(({ id }) => id)).toEqual(order);
});
