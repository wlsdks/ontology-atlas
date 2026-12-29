import { describe, expect, it } from 'vitest';

import { fileAt } from '../ticket.fixture';
import type { StepOfTicket } from '../steps-of-ticket';
import { activitySays } from './activity-says';
import { stepOf } from './step.fixture';

const MINUTE_MS = 60_000;
const NOW_MS = 100 * MINUTE_MS;
const ago = (minutes: number) => NOW_MS - minutes * MINUTE_MS;
const says = (...steps: StepOfTicket[]) => activitySays(steps.toSorted((one, other) => other.step.startedAtMs - one.step.startedAtMs), [{ ...fileAt('a.ts'), changedAt: new Date(ago(4)).toISOString() }, { ...fileAt('b.ts'), changedAt: new Date(ago(40)).toISOString() }], NOW_MS);
const test = (minutes: number, patch: Partial<Parameters<typeof stepOf>[0]> = {}) => stepOf({ kind: 'test', startedAtMs: ago(minutes), ...patch });
const edit = (minutes: number) => stepOf({ tool: 'Edit', words: 'a.ts', startedAtMs: ago(minutes), tookMs: 100 });

describe('activitySays', () => {
  it('says that nothing was done where there is no step', () => {
    expect(says()).toEqual({ kind: 'nothing' });
  });

  it('says first that one command failed three times or more in a row, also with edits between and while it runs again', () => {
    const failed = [9, 7, 5].map((minutes) => test(minutes, { failed: true }));
    expect(says(...failed, edit(8), edit(6))).toEqual({ kind: 'fails-again', count: 3 });
    expect(says(...failed, test(1, { tookMs: null }))).toEqual({ kind: 'fails-again', count: 3 });
    expect(says(...failed.slice(1), edit(1)).kind).toBe('last-test');
    expect(says(...failed, test(1)).kind, 'it passed since').toBe('last-test');
    expect(says(...[9, 7, 1].map((minutes) => test(minutes, { failed: true, words: `pnpm vitest ${minutes}` }))).kind, 'three commands').toBe('last-test');
    expect(says(...[9, 7, 1].map((minutes) => stepOf({ words: 'python3', command: null, scriptLines: 4, failed: true, startedAtMs: ago(minutes) }))).kind, 'scripts whose words nobody saw').toBe('edited');
  });

  it('says since when nothing is new only where nothing runs', () => {
    expect(says(test(7, { failed: true, tookMs: MINUTE_MS }))).toEqual({ kind: 'still', minutes: 6 });
    expect(says(test(7, { tookMs: null }))).toEqual({ kind: 'first-test-runs' });
  });

  it('says how the last test ended, what came before it, and that it runs again', () => {
    expect(says(test(9, { failed: true }), test(6, { failed: true }), test(3), test(1, { tookMs: null }))).toEqual({ kind: 'last-test', ended: 'passed', failedBefore: 2, runsAgain: true });
    expect(says(test(3, { command: 'pnpm test | tail' }))).toEqual({ kind: 'last-test', ended: 'not-known', failedBefore: 0, runsAgain: false });
  });

  it('counts the files that changed since the first step it holds, where no test ran', () => {
    expect(says(edit(6), edit(2))).toEqual({ kind: 'edited', minutes: 6, files: 1 });
  });
});
