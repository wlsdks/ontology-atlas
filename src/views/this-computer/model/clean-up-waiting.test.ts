import { expect, it } from 'vitest';

import type { CleanUpRow, CleanUpRows } from './clean-up-rows';
import { barScaleOf } from './clean-up-sizes';
import { waitingRowsOf } from './clean-up-waiting';

const GB = 1_000_000_000;
const row = (id: string, patch: Partial<CleanUpRow> = {}): CleanUpRow => ({
  id, planKey: null, name: id, path: `/${id}`, bytes: undefined, parts: null, line: { kind: 'inBase' }, branch: id, lastCommitAtMs: null, isMerged: false, server: null, ...patch,
});
const rowsOf = (patch: Partial<CleanUpRows>): CleanUpRows => ({ merged: [], branches: [], cache: [], kept: [], others: [], readingId: null, ...patch });

it('gives an amount only to a row that grows no more', () => {
  const counted = [{ worktreeId: 'done', heldBytes: 3 * GB, isWhole: true }, { worktreeId: 'growing', heldBytes: 5 * GB, isWhole: false }];
  const { kept } = waitingRowsOf(rowsOf({ kept: [row('done'), row('growing'), row('waiting')] }), { counted, isPlanTold: false });
  expect(kept.map(({ bytes, parts }) => [bytes, parts?.restBytes])).toEqual([[3 * GB, 3 * GB], [undefined, 5 * GB], [undefined, undefined]]);
});

it('says of no row that it goes while the plan is awaited, and draws it as long as it will be', () => {
  const parts = { cacheBytes: 4 * GB, stayingCacheBytes: 0, nodeModulesBytes: GB, restBytes: GB };
  const waiting = waitingRowsOf(rowsOf({ cache: [row('built', { bytes: 4 * GB, parts })], readingId: 'read' }), { counted: [], isPlanTold: false });
  expect([waiting.cache, waiting.merged]).toEqual([[], []]);
  expect(waiting.kept[0]).toMatchObject({ bytes: 6 * GB, parts: { cacheBytes: 0, restBytes: 6 * GB }, line: null });
});

it('keeps the scale while the largest grows, so that the other bars stand still', () => {
  const at = (gb: number) => barScaleOf(waitingRowsOf(rowsOf({ kept: [row('one')] }), { counted: [{ worktreeId: 'one', heldBytes: gb * GB, isWhole: false }], isPlanTold: false }), 500, true);
  expect(at(2)).toBe(at(31));
  expect(at(33)).toBeLessThan(at(31));
});
