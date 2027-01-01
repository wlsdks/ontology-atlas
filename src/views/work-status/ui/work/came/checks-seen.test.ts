import { expect, it } from 'vitest';

import type { TaskChangesRead } from '../../../model/work/changes-reader';
import { endOf, none, NOW_MS, reportOf, runOf, seenOf } from './came.fixture';
import { checkAskOf, rowChecksOf, seenChecksOf } from './checks-seen';
import { rowCameOf, withChecks } from './what-came';

const PASSED = { kind: 'passed', tests: null } as const;
const FAILED = { kind: 'failed', tests: 3 } as const;
const ago = (minutes: number) => new Date(NOW_MS - minutes * 60_000).toISOString();
const fileAt = (path: string, minutes: number | null) => ({ path, how: { kind: minutes === null ? ('deleted' as const) : ('edited' as const) }, changedAt: minutes === null ? null : ago(minutes) });
const changed = (minutes: number, landed: 'not-seen' | 'whole' = 'not-seen') => ({ kind: 'read', landed, files: [{ ...fileAt('src/cart.ts', minutes), kind: 'code' }] }) as unknown as TaskChangesRead;
const standsOf = (...args: Parameters<typeof seenChecksOf>) => seenChecksOf(...args).rows.map(({ kind, stands }) => `${kind} ${stands}`);

it('says passed only of a run that began after the last edit', () => {
  const runs = [runOf('test', PASSED, 10)];
  expect(standsOf(seenOf(runs), [fileAt('a.ts', 20)])).toEqual(['test passed']);
  const late = seenChecksOf(seenOf(runs), [fileAt('a.ts', 20), fileAt('b.ts', 5), fileAt('c.ts', 9.95)]).rows[0];
  expect(late).toMatchObject({ stands: 'outdated', changedAfter: ['b.ts', 'c.ts'] });
});

it('takes files that a command removed or moved for an edit, whose time no file tells', () => {
  expect(standsOf(seenOf([runOf('test', PASSED, 10)], { tookAwayAt: ago(5) }), [fileAt('a.ts', 20), fileAt('gone.ts', null)])).toEqual(['test outdated']);
});

it('does not take a trial file that the agent made and put away for an edit', () => {
  expect(standsOf(seenOf([runOf('test', PASSED, 10)], { tookAwayAt: ago(5) }), [fileAt('a.ts', 20)])).toEqual(['test passed']);
});

it('does not let a later run hide another command that failed since the edit', () => {
  const runs = [runOf('test', PASSED, 5, 'pnpm test one'), runOf('test', FAILED, 8, 'pnpm test two'), runOf('lint', PASSED, 3)];
  expect(standsOf(seenOf(runs), [fileAt('a.ts', 20)])).toEqual(['test failed', 'lint passed']);
  expect(standsOf(seenOf(runs), [fileAt('a.ts', 7)])).toEqual(['test passed', 'lint passed']);
});

it('speaks in the row of a failure until the work is in the main branch, and once of a check that is outdated', () => {
  const failed = seenOf([runOf('test', FAILED, 10)]);
  const outdated = seenOf([runOf('test', PASSED, 30)]);
  expect(rowChecksOf(failed, changed(20), false)?.stands).toBe('failed');
  expect(rowChecksOf(failed, changed(20, 'whole'), true)).toBeNull();
  expect(rowChecksOf(outdated, changed(20), true)?.stands).toBe('outdated');
  expect(rowChecksOf(outdated, changed(20), false)).toBeNull();
  expect(rowChecksOf(failed, null, true)).toBeNull();
  expect(rowChecksOf(seenOf([runOf('test', { kind: 'ran-none' }, 10)]), changed(20), true)?.stands, 'the agent may say that they passed').toBe('ran-none');
});

it('puts what Atlas saw ahead of a report that nothing is missing, and behind an end that went wrong', () => {
  const checks = seenOf([runOf('test', FAILED, 10)]);
  const calm = endOf({ told: { kind: 'report', report: reportOf({ leftOut: none, notChecked: none }) } }, 'yes', checks);
  expect(withChecks(rowCameOf(calm, true), calm, changed(20))?.says).toMatchObject({ is: 'checks', report: null });
  const withWords = endOf({}, 'yes', checks);
  expect(withChecks(rowCameOf(withWords, true), withWords, changed(20))?.says).toMatchObject({ is: 'checks', report: { is: 'report' } });
  const broke = endOf({ how: { kind: 'before-its-end', why: 'failed' }, told: { kind: 'nothing' } }, 'yes', checks);
  expect(withChecks(rowCameOf(broke, true), broke, changed(20))?.says).toEqual({ is: 'failed' });
});

it('keeps a pass since the last edit when a later command found no test', () => {
  const runs = [runOf('test', { kind: 'ran-none' }, 5, 'pnpm test typo'), runOf('test', PASSED, 8)];
  expect(standsOf(seenOf(runs), [fileAt('a.ts', 20)])).toEqual(['test passed']);
});

it('does not let an older pass stand for a newer run whose result nobody saw', () => {
  const runs = [runOf('test', { kind: 'not-known' }, 5, 'pnpm test > o.txt; echo $?'), runOf('test', PASSED, 8, 'pnpm vitest run cart')];
  expect(standsOf(seenOf(runs), [fileAt('a.ts', 20)])).toEqual(['test not-known']);
  expect(standsOf(seenOf(runs.toReversed()), [fileAt('a.ts', 20)])).toEqual(['test passed']);
});

it('asks for the worst first, and for nothing where all passed', () => {
  const askOf = (...runs: ReturnType<typeof runOf>[]) => checkAskOf({ ...seenChecksOf(seenOf(runs), [fileAt('a.ts', 20)]), files: [{ kind: 'code' }] })?.do ?? null;
  expect(askOf(runOf('test', FAILED, 5), runOf('lint', PASSED, 30))).toBe('fix');
  expect(askOf(runOf('test', PASSED, 30))).toBe('again');
  expect(askOf(runOf('lint', PASSED, 5))).toBe('test');
  expect(askOf()).toBe('test');
  expect(askOf(runOf('test', PASSED, 5))).toBeNull();
  expect(askOf(runOf('test', { kind: 'ran-none' }, 5)), 'the same command would find none again').toBe('test');
});

it('takes what Git put back for an edit, though the file left the list', () => {
  expect(standsOf(seenOf([runOf('test', PASSED, 10)], { editedAt: ago(5) }), [fileAt('a.ts', 20)])).toEqual(['test outdated']);
});

it('does not call a check outdated for what its own command wrote before it', () => {
  const run = { ...runOf('test', PASSED, 10), endedAt: ago(8) };
  expect(standsOf(seenOf([run]), [fileAt('a.ts', 9)])).toEqual(['test outdated']);
  expect(standsOf(seenOf([{ ...run, editsFirst: true }]), [fileAt('a.ts', 9)])).toEqual(['test passed']);
  expect(standsOf(seenOf([{ ...run, editsFirst: true }]), [fileAt('a.ts', 7)])).toEqual(['test outdated']);
});
