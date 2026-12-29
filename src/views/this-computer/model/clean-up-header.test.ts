import { expect, it } from 'vitest';

import type { BuildOutputClearing } from '@/shared/contract/work-status';
import { IDLE_CLEANUP, type CleanupRow } from '@/widgets/work-monitor/model/cleanup-run';

import { headerStateOf, type HeaderFacts } from './clean-up-header';
import type { CleanUpRow, CleanUpRows } from './clean-up-rows';
import type { CleanUpRun } from './clean-up-run';
import type { CacheStatus, CacheTurn } from './clean-up-turns';

const GB = 1_000_000_000;
const row = (id: string, gb: number): CleanUpRow => ({ id, planKey: `branch:${id}`, name: id, path: `/${id}`, bytes: gb * GB, line: null, server: null });
const ROWS: CleanUpRows = { merged: [row('done', 9.9)], branches: [], cache: [row('large', 20.9), row('small', 8.2)], kept: [] };
const NOTHING: CleanUpRows = { merged: [], branches: [], cache: [], kept: [row('main', 5)] };
const clearing = (phase: BuildOutputClearing['phase']): BuildOutputClearing => ({ phase, step: 'whole-profile' });
const turn = (status: CacheStatus): CacheTurn => ({ status, wentBytes: status === 'cleared' ? GB : 0, hasCleared: status === 'cleared', hasFailed: status === 'failed' });
const run = (phase: CleanUpRun['phase'], large: CacheStatus = 'waiting', small: CacheStatus = 'waiting'): CleanUpRun => ({
  root: '/shop', rows: ROWS, phase, hasRemoval: true, turns: new Map([['large', turn(large)], ['small', turn(small)]]), freeBeforeBytes: 0, freeBytes: 0, gainedBytes: 12.7 * GB,
});
const removed = { ...IDLE_CLEANUP, phase: 'done' as const, rows: [{ item: { key: 'branch:done' }, status: 'removed' } as unknown as CleanupRow] };
const state = (patch: Partial<HeaderFacts> = {}) => headerStateOf({ isAnswered: true, isMeasuring: false, rows: ROWS, run: null, isElsewhere: false, cleanup: IDLE_CLEANUP, clearing: null, isRuleOn: false, hasFoundMore: false, ...patch });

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

it('says each step of a press, and has a stop only from the build cache on', () => {
  expect(state({ run: run('removing'), cleanup: { ...IDLE_CLEANUP, phase: 'fetching' } }).kind).toBe('checking');
  expect(state({ run: run('removing'), cleanup: { ...IDLE_CLEANUP, phase: 'removing' } })).toMatchObject({ act: 'removing', turn: { at: 1, of: 3 }, canStop: false });
  expect(state({ run: run('clearing', 'cleared', 'clearing'), cleanup: removed, clearing: clearing('clearing') })).toMatchObject({ act: 'clearing', turn: { at: 3, of: 3 }, canStop: true });
  expect(state({ run: run('clearing'), cleanup: removed, clearing: clearing('stopping') }).kind).toBe('stopping');
  expect(state({ run: run('clearing'), cleanup: removed, clearing: clearing('awaiting-space') }).kind).toBe('awaiting');
});

it('says what the disk gained and offers again only what is left', () => {
  expect(state({ run: run('ended', 'cleared', 'cleared'), cleanup: removed })).toMatchObject({ kind: 'ended', gainedGb: 12, left: null, canPutBack: true });
  expect(state({ run: run('ended', 'cleared', 'failed'), cleanup: removed })).toMatchObject({ left: { why: 'failed', sizeGb: 8 } });
  expect(state({ run: run('ended', 'cleared', 'waiting'), cleanup: removed })).toMatchObject({ left: { why: 'stopped', sizeGb: 8 } });
});

it('claims no space where nothing was deleted', () => {
  expect(state({ run: { ...run('ended', 'failed', 'failed'), hasRemoval: false } })).toMatchObject({ gainedGb: null, failed: 'cache', left: { sizeGb: 28 } });
});
