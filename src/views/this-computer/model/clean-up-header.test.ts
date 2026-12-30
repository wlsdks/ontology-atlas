import { expect, it } from 'vitest';

import type { BuildOutputClearing } from '@/shared/contract/work-status';
import { IDLE_CLEANUP, type CleanupRow } from '@/widgets/work-monitor/model/cleanup-run';

import { headerStateOf, type HeaderFacts } from './clean-up-header';
import type { CleanUpRow, CleanUpRows } from './clean-up-rows';
import type { CleanUpRun } from './clean-up-run';
import type { CacheStatus, CacheTurn } from './clean-up-turns';

const GB = 1_000_000_000;
const row = (id: string, gb: number): CleanUpRow => ({ id, planKey: `branch:${id}`, name: id, path: `/${id}`, bytes: gb * GB, parts: null, line: null, server: null, branch: null, lastCommitAtMs: null, isMerged: false });
const ROWS: CleanUpRows = { merged: [row('done', 9.9)], branches: [], cache: [row('large', 20.9), row('small', 8.2)], kept: [], others: [], readingId: 'shown' };
const NOTHING: CleanUpRows = { merged: [], branches: [], cache: [], kept: [row('main', 5)], others: [], readingId: 'shown' };
const clearing = (phase: BuildOutputClearing['phase']): BuildOutputClearing => ({ phase, step: 'whole-profile', clearId: 'clear' });
const turn = (status: CacheStatus): CacheTurn => ({ status, wentBytes: status === 'cleared' ? GB : 0, hasCleared: status === 'cleared', hasFailed: status === 'failed', hasStayed: false, isRemeasured: false, code: null });
const run = (phase: CleanUpRun['phase'], large: CacheStatus = 'waiting', small: CacheStatus = 'waiting'): CleanUpRun => ({
  root: '/shop', rows: ROWS, phase, isStopWanted: false, removal: IDLE_CLEANUP, turns: new Map([['large', turn(large)], ['small', turn(small)]]), freeBeforeBytes: 0, freeBytes: 0, gainedBeforeBytes: 0, gainedBytes: 12.7 * GB,
});
const removed = { ...IDLE_CLEANUP, root: '/shop', phase: 'done' as const, rows: [{ item: { key: 'branch:done' }, status: 'removed' } as unknown as CleanupRow] };
/** `run` tells of the cleanup in the slot unless it says another. */
const state = ({ run: pressed = null, ...patch }: Partial<HeaderFacts> = {}) => headerStateOf({ isAnswered: true, isMeasuring: false, rows: ROWS, isElsewhere: false, cleanup: IDLE_CLEANUP, clearing: null, isRuleOn: false, hasFoundMore: false, root: '/shop', hasOrigin: true, fetch: 'none', ...patch, run: pressed?.removal === IDLE_CLEANUP ? { ...pressed, removal: patch.cleanup ?? IDLE_CLEANUP } : pressed });

it('offers the sum of the rows, each rounded down, and nothing while it measures or where nothing can go', () => {
  expect(state()).toMatchObject({ kind: 'ready', sizeGb: 37 });
  expect(state({ isMeasuring: true }).kind).toBe('measuring');
  expect(state({ isAnswered: false }).kind).toBe('unread');
  expect(state({ rows: NOTHING }).kind).toBe('nothing');
});

it('offers no press while a clear or a cleanup goes on that was not pressed here', () => {
  expect(state({ clearing: clearing('clearing') })).toMatchObject({ kind: 'working', act: 'clearing', canStop: true });
  expect(state({ clearing: clearing('clearing'), isRuleOn: true })).toMatchObject({ canStop: false });
  expect(state({ isElsewhere: true })).toMatchObject({ kind: 'working', canStop: false });
  expect(state({ cleanup: { ...IDLE_CLEANUP, phase: 'removing' } })).toMatchObject({ kind: 'working', act: 'removing', canStop: false });
});

it('says each step of a press, each with a stop, and counts every line of its card', () => {
  expect(state({ run: run('removing'), cleanup: { ...IDLE_CLEANUP, phase: 'fetching' } }).kind).toBe('checking');
  expect(state({ run: run('removing'), cleanup: { ...IDLE_CLEANUP, phase: 'removing' } })).toMatchObject({ act: 'removing', turn: { at: 1, of: 3 }, canStop: true });
  expect(state({ run: { ...run('removing'), isStopWanted: true }, cleanup: { ...IDLE_CLEANUP, phase: 'removing' } }).kind).toBe('stopping');
  const branches = ['a', 'b'].map((name) => ({ planKey: name, name, lastCommitAtMs: null }));
  expect(state({ run: { ...run('removing'), rows: { ...ROWS, branches } }, cleanup: { ...IDLE_CLEANUP, phase: 'removing' } })).toMatchObject({ turn: { at: 1, of: 5 } });
  expect(state({ run: run('clearing', 'cleared', 'clearing'), cleanup: removed, clearing: clearing('clearing') })).toMatchObject({ act: 'clearing', turn: { at: 3, of: 3 }, canStop: true });
  expect(state({ run: run('clearing'), cleanup: removed, clearing: clearing('stopping') }).kind).toBe('stopping');
  expect(state({ run: run('clearing'), cleanup: removed, clearing: clearing('awaiting-space') }).kind).toBe('awaiting');
  expect(state({ run: run('clearingOthers', 'cleared'), cleanup: removed, clearing: clearing('awaiting-space') }), 'another repository goes while the disk still settles').toMatchObject({ act: 'clearing', canStop: true });
  expect(state({ run: { ...run('clearingOthers'), isStopWanted: true }, cleanup: removed }).kind).toBe('stopping');
});

it('says stopping only after a Stop while the disk settles', () => {
  const settling = { ...run('settling'), turns: new Map() };
  expect(state({ run: settling, cleanup: removed }).kind).toBe('awaiting');
  expect(state({ run: { ...settling, isStopWanted: true }, cleanup: removed }).kind).toBe('stopping');
});

it('says what the disk gained and offers again only what is left', () => {
  expect(state({ run: run('ended', 'cleared', 'cleared'), cleanup: removed })).toMatchObject({ kind: 'ended', gainedGb: 12, left: null, canPutBack: true });
  expect(state({ run: run('ended', 'cleared', 'failed'), cleanup: removed })).toMatchObject({ left: { why: 'failed', sizeGb: 8 } });
  expect(state({ run: run('ended', 'cleared', 'waiting'), cleanup: removed })).toMatchObject({ left: { why: 'stopped', sizeGb: 8 } });
});

it('says that no figure came rather than that nothing was gained', () => {
  const ended = run('ended', 'cleared', 'cleared');
  expect(state({ run: { ...ended, gainedBytes: null }, cleanup: removed })).toMatchObject({ isGainUnread: true });
  expect(state({ run: { ...ended, gainedBytes: 0 }, cleanup: removed })).toMatchObject({ isGainUnread: false, gainedGb: 0 });
});

it('claims no space where nothing was deleted', () => {
  expect(state({ run: { ...run('ended', 'failed', 'failed'), removal: null } })).toMatchObject({ gainedGb: null, failed: 'cache', left: { sizeGb: 28 } });
});

it('offers Put back only while the one cleanup there is is of this repository', () => {
  const pressed = { ...run('ended', 'cleared', 'cleared'), removal: removed };
  const others = { ...removed, root: '/other' };
  expect(state({ run: pressed, cleanup: removed })).toMatchObject({ gainedGb: 12, canPutBack: true });
  expect(state({ run: pressed, cleanup: others })).toMatchObject({ gainedGb: 12, canPutBack: false });
  expect(state({ run: pressed, cleanup: IDLE_CLEANUP })).toMatchObject({ gainedGb: 12, canPutBack: false });
  const stoppedEarly = { ...run('ended'), isStopWanted: true, removal: { ...IDLE_CLEANUP, root: '/shop', phase: 'fetching' as const } };
  expect(state({ run: stoppedEarly, cleanup: removed }), 'this press removed nothing, so the one before it can come back').toMatchObject({ isStopped: true, canPutBack: true, putBack: null });
  expect(state({ run: stoppedEarly, cleanup: { ...removed, putBack: 'running' } }).kind).toBe('puttingBack');
});

it('still offers Put back of a cleanup of this repository once its run was left', () => {
  expect(state({ rows: NOTHING, cleanup: removed })).toMatchObject({ kind: 'nothing', canPutBack: true });
  expect(state({ isMeasuring: true, cleanup: removed })).toEqual({ kind: 'measuring', canPutBack: true });
  expect(state({ cleanup: { ...removed, root: '/other' } })).toMatchObject({ kind: 'ready', canPutBack: false });
});

it('offers Fetch while nothing merged stands and there is an origin, and says when that failed', () => {
  expect(state({ rows: NOTHING })).toMatchObject({ kind: 'nothing', canFetch: true, hasFetchFailed: false });
  expect(state({ rows: { ...ROWS, merged: [] } })).toMatchObject({ kind: 'ready', canFetch: true });
  expect(state()).toMatchObject({ canFetch: false });
  expect(state({ rows: NOTHING, hasOrigin: false })).toMatchObject({ canFetch: false });
  expect(state({ rows: NOTHING, fetch: 'running' })).toMatchObject({ kind: 'nothing', isFetching: true });
  expect(state({ rows: NOTHING, fetch: 'failed' })).toMatchObject({ kind: 'nothing', hasFetchFailed: true });
});

it('counts all that the press deletes, and only what it has', () => {
  expect(state()).toMatchObject({ takes: { trees: 1, branches: 0, caches: 2 } });
  const merged = [{ ...row('done', 9), branch: 'feat/done' }];
  expect(state({ rows: { ...ROWS, merged, branches: [{ planKey: 'x', name: 'x', lastCommitAtMs: null }] } })).toMatchObject({ takes: { trees: 1, branches: 2, caches: 2 } });
});

it('says stopped, and offers the merged that the stop left with the rest', () => {
  const kept = { ...removed, rows: [{ item: { key: 'branch:done' }, status: 'kept', code: 'cleanup-stopped' } as unknown as CleanupRow] };
  const stopped = { ...run('ended'), isStopWanted: true, gainedBytes: 0 };
  expect(state({ run: stopped, cleanup: kept })).toMatchObject({ isStopped: true, gainedGb: null, left: { why: 'stopped', sizeGb: 37, hasMerged: true } });
  expect(state({ run: { ...run('ended', 'cleared', 'cleared'), isStopWanted: true }, cleanup: removed })).toMatchObject({ isStopped: false, left: null });
  expect(state({ run: { ...run('ended', 'cleared', 'failed'), isStopWanted: true }, cleanup: removed }), 'the stop came in the last folder').toMatchObject({ isStopped: false, left: { why: 'failed' } });
});

it('offers nothing while a size is read again, tells what failed beside it, and then offers the new size', () => {
  expect(state({ run: { ...run('ended', 'changed', 'failed'), removal: null } })).toMatchObject({ sizes: 'reading', left: null, failed: 'cache' });
  const again = { ...run('ended', 'waiting', 'stays'), removal: null };
  expect(state({ run: { ...again, turns: new Map([...again.turns, ['large', { ...turn('waiting'), isRemeasured: true }]]) } })).toMatchObject({ sizes: 'readAgain', isStopped: false, left: { why: 'changed', sizeGb: 20 } });
});
