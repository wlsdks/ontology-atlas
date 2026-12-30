import { describe, expect, it } from 'vitest';

import { IDLE_CLEANUP, type CleanupRow } from '@/widgets/work-monitor/model/cleanup-run';

import type { CleanUpRow } from './clean-up-rows';
import { cacheStanding, diskPart, mergedStanding, staysGbOf, turnsAgain, waitingTurns, withTurn, type CacheTurns } from './clean-up-turns';

const GB = 1_000_000_000;
const row = (id: string, gb: number): CleanUpRow => ({ id, planKey: `branch:${id}`, name: id, path: `/${id}`, bytes: gb * GB, parts: null, line: null, server: null, branch: null, lastCommitAtMs: null, isMerged: false });
const [A, B] = [row('a', 20), row('b', 10)] as [CleanUpRow, CleanUpRow];
const worktreeIds = ['a', 'a', 'b'];
const done = { kind: 'done', did: { extent: 'whole', freeBytes: null } } as const;
const refused = (code: 'build-output-delete-failed' | 'build-output-stays' | 'build-output-stopped') => ({ kind: 'not-done', failure: { code, class: 'not-now', retry: { kind: 'ask' } } }) as never;
const turn = (turns: CacheTurns, n: number, became: typeof done | null, freedGb = 0) => withTurn(turns, [A, B], { worktreeIds, n, became }, freedGb * GB);

describe('the build cache of a worktree through the clear', () => {
  it('stays whole until its last folder went, and then is gone whatever the disk shows', () => {
    const first = turn(turn(waitingTurns([A, B]), 0, null), 0, done, 5);
    expect(cacheStanding(A, first.get('a'))).toMatchObject({ says: 'clearing', isGone: false, leftGb: 15 });
    expect(cacheStanding(A, turn(first, 1, done).get('a'))).toMatchObject({ isGone: true, leftGb: 0 });
    expect(cacheStanding(B, first.get('b'))).toMatchObject({ says: null, leftGb: 10 });
  });

  it('keeps what a failed folder left, and has a turn again', () => {
    const failed = turn(turn(waitingTurns([A, B]), 0, done, 5), 1, refused('build-output-delete-failed'));
    expect(cacheStanding(A, failed.get('a'))).toMatchObject({ says: 'failed', isGone: false, leftGb: 15 });
    expect(turnsAgain(failed).get('a')!.status).toBe('waiting');
  });

  it('waits with what is left where a stop came between two of its folders', () => {
    const stopped = turn(turn(waitingTurns([A, B]), 0, done, 5), 1, refused('build-output-stopped'));
    expect(stopped.get('a')!.status).toBe('waiting');
    expect(cacheStanding(A, stopped.get('a'))).toMatchObject({ isGone: false, wentGb: 5, leftGb: 15 });
  });

  it('is told as gone in part where one of its folders stayed', () => {
    const partly = turn(turn(waitingTurns([A, B]), 0, done, 5), 1, refused('build-output-stays'));
    expect(cacheStanding(A, partly.get('a'))).toMatchObject({ says: 'partly', isGone: false, wentGb: 5, leftGb: 15, tone: 'stays' });
  });

  it('keeps why it failed', () => {
    expect(turn(waitingTurns([A, B]), 2, refused('build-output-delete-failed')).get('b')!.code).toBe('build-output-delete-failed');
  });

  it('is said to be in use where it was refused at its turn', () => {
    expect(cacheStanding(B, turn(waitingTurns([A, B]), 2, refused('build-output-stays')).get('b'))).toMatchObject({ tone: 'stays', says: 'refused' });
  });
});

describe('a merged worktree', () => {
  const after = (status: CleanupRow['status']) => mergedStanding(A, { ...IDLE_CLEANUP, phase: 'done', rows: [{ item: { key: 'branch:a' }, status, code: null } as unknown as CleanupRow] });

  it.each([['removed', true], ['gone', true], ['kept', false], ['folderLeft', false], ['unknown', false], ['putBack', false]] as const)('after %s is shown as gone: %s', (status, isGone) => {
    expect(after(status).isGone).toBe(isGone);
  });

  it.each(['putBack', 'settingsStopped', 'filesHeld'] as const)('after %s has no size, since its build output did not come back', (status) => {
    expect(after(status)).toMatchObject({ says: 'putBack', leftGb: 0, tone: 'stays' });
  });

  it('whose branch Git kept says so', () => {
    expect(after('branchLeft')).toMatchObject({ says: 'branchLeft', isGone: true });
  });

  it('that the fetch no longer lists stays', () => {
    expect(mergedStanding(A, { ...IDLE_CLEANUP, phase: 'done' })).toMatchObject({ tone: 'stays', isGone: false });
  });
});

describe('what stays on the disk', () => {
  const goes = { tone: 'goes', wentGb: 0, leftGb: 20, isGone: false, says: null } as const;
  const room = { totalGb: 994, freeGb: 355, freeAtPressGb: 345 };

  it('and what is free add up to the disk once the space came back', () => {
    const parts = [diskPart(A, { ...goes, wentGb: 20, leftGb: 0 }), diskPart(B, { ...goes, tone: 'stays', leftGb: 10 })];
    expect(staysGbOf(parts, { ...room, isRunning: false })).toBe(994 - 355);
  });

  it('does not grow while the space of a folder that went is not back yet', () => {
    const before = staysGbOf([diskPart(A, goes)], { ...room, isRunning: true });
    expect(staysGbOf([diskPart(A, { ...goes, leftGb: 0 })], { ...room, isRunning: true })).toBe(before);
  });
});
