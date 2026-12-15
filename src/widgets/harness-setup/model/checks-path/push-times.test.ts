import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { parsePushTimes, pushTimesState, skippedLanes, type PushTimesState } from './push-times';

const FIXTURES = join(__dirname, '../../../../../tests/fixtures/harness-push-times');
const fixture = (name: string) => readFileSync(join(FIXTURES, name), 'utf8');
const read = (text: string) => pushTimesState({ status: 'read', path: '/repo/.git/atlas-push-times.tsv', failure: null, text });
const table = (state: PushTimesState) => {
  if (state.state !== 'read') throw new Error(`expected a table, got ${state.state}`);
  return state.table;
};

/** An independent reading of the fixture: every whole `push` line with its lane lines, no torn end. */
function oracle(text: string) {
  const whole = text.slice(0, text.lastIndexOf('\n') + 1).split('\n');
  const pushes: { seconds: number; outcome: string; branches: string; lanes: string[][] }[] = [];
  let lanes: string[][] = [];
  for (const line of whole) {
    const fields = line.split('\t');
    if (fields[0] === 'lane' && /^\d+$/.test(fields[3] ?? '')) lanes.push(fields);
    if (fields[0] === 'push' && /^\d+$/.test(fields[1] ?? '')) {
      pushes.push({ seconds: Number(fields[3]), outcome: fields[2]!, branches: fields[4]!, lanes });
      lanes = [];
    }
  }
  return pushes;
}

describe('parsePushTimes', () => {
  it('reads a push line with its lane lines, branches and budget', () => {
    const [push, ...rest] = parsePushTimes('lane\tunit\tpass\t6\nlane\tcrates\tskip\t0\tproven\npush\t1797296400\tpass\t23\tfeat/a fix/b\t90\n');
    expect(rest).toEqual([]);
    expect(push).toEqual({
      endedMs: 1797296400_000,
      outcome: 'pass',
      seconds: 23,
      branches: ['feat/a', 'fix/b'],
      budgetSeconds: 90,
      lanes: [
        { name: 'unit', outcome: 'pass', seconds: 6, cause: null },
        { name: 'crates', outcome: 'skip', seconds: 0, cause: 'proven' },
      ],
    });
  });

  it('skips blank and # lines, unknown kinds, malformed lines, lanes with no push after them, and a torn end', () => {
    const text = [
      '# a comment',
      '',
      'note\tunknown kind',
      'lane\tunit\tpass\tslow',
      'lane\t\tpass\t4',
      `lane\t${'x'.repeat(65)}\tpass\t4`,
      'lane\tunit\tmaybe\t4',
      'lane\tunit\tpass\t86401',
      'push\tyesterday\tpass\t9\tmain',
      'push\t1797296400\tpass\t9\ta b c d e f',
      'push\t1797296400\tpass\t9\tmain\tsoon',
      'push\t1797296400\tpass\t9',
      'lane\tlint\tpass\t3\textra\tfields',
      'push\t1797296400\tpass\t9\tmain\t90\tmore',
      'lane\tunit\tpass\t5',
      'push\t1797296500\tpass\t7\tmain',
    ].join('\n');
    const pushes = parsePushTimes(text);
    expect(pushes).toHaveLength(1);
    expect(pushes[0]!.lanes).toEqual([{ name: 'lint', outcome: 'pass', seconds: 3, cause: null }]);
    expect(pushes[0]!.budgetSeconds).toBe(90);
  });

  it('drops the lane lines before a rejected push line, so they never join the next push', () => {
    const text = 'lane\tstale\tpass\t40\npush\t1797296400\tmaybe\t41\tmain\nlane\tunit\tpass\t6\npush\t1797296460\tpass\t7\tmain\n';
    const pushes = parsePushTimes(text);
    expect(pushes).toHaveLength(1);
    expect(pushes[0]!.lanes.map((lane) => lane.name)).toEqual(['unit']);
  });

  it('caps a branch at 255 characters and a lane name at 64, rejecting the line past either', () => {
    const push = (branch: string) => `push\t1797296400\tpass\t9\t${branch}\n`;
    expect(parsePushTimes(push(`feat/${'b'.repeat(250)}`))[0]!.branches).toEqual([`feat/${'b'.repeat(250)}`]);
    expect(parsePushTimes(push(`feat/${'b'.repeat(251)}`))).toEqual([]);
    expect(parsePushTimes(push(`main feat/${'b'.repeat(251)}`))).toEqual([]);
    const lane = (name: string) => parsePushTimes(`lane\t${name}\tpass\t3\n${push('main')}`)[0]!.lanes.map((run) => run.name);
    expect(lane('한'.repeat(64))).toEqual(['한'.repeat(64)]);
    expect(lane('한'.repeat(65))).toEqual([]);
  });

  it('reads `-` as no branch and any cause other than proven or missing as none', () => {
    const [push] = parsePushTimes('lane\tfmt\tskip\t0\tlater\nlane\tlint\tpass\t2\tproven\npush\t1797296400\tpass\t1\t-\n');
    expect(push!.branches).toEqual([]);
    expect(push!.budgetSeconds).toBeNull();
    expect(push!.lanes.map((lane) => lane.cause)).toEqual([null, null]);
  });
});

describe('pushTimesState', () => {
  it('tells no record, an unreadable one and one with no valid push line apart', () => {
    expect(pushTimesState(undefined)).toEqual({ state: 'absent' });
    expect(pushTimesState({ status: 'missing', path: null, failure: null, text: null })).toEqual({ state: 'none' });
    // A folder with no `.git` of its own is not a repository with no record yet.
    expect(pushTimesState({ status: 'no-git-folder', path: null, failure: null, text: null })).toEqual({ state: 'noGitFolder' });
    expect(pushTimesState({ status: 'unreadable', path: '/g/atlas-push-times.tsv', failure: 'link', text: null })).toEqual({ state: 'unreadable', path: '/g/atlas-push-times.tsv' });
    expect(pushTimesState({ status: 'invalid', path: '/g/atlas-push-times.tsv', failure: null, text: null }).state).toBe('unreadable');
    expect(read(fixture('no-valid-push.tsv')).state).toBe('unreadable');
    expect(read('').state).toBe('unreadable');
  });
});

describe('pushTimesTable (criterion 4)', () => {
  it('one push: every last cell filled, no range from one run', () => {
    const { rows, lastPush } = table(read(fixture('one-push.tsv')));
    expect(lastPush.branches).toEqual(['feat/push-times']);
    expect(rows.map((row) => [row.lane, row.last, row.range])).toEqual([
      [null, { kind: 'time', seconds: 23 }, null],
      ['typecheck', { kind: 'time', seconds: 21 }, null],
      ['lint', { kind: 'time', seconds: 9 }, null],
      ['unit', { kind: 'time', seconds: 6 }, null],
      ['crates', { kind: 'skipped', cause: 'proven' }, null],
    ]);
    expect(rows.find((row) => row.lane === 'crates')!.dotSeconds).toBeNull();
    // One pass, the last push's own run: its time already stands in the Last cell.
    expect(rows.map((row) => row.onePass)).toEqual([
      { seconds: 23, last: true },
      { seconds: 21, last: true },
      { seconds: 9, last: true },
      { seconds: 6, last: true },
      null,
    ]);
  });

  it('many pushes: every figure equals one computed from the lines', () => {
    const text = fixture('many-pushes.tsv');
    const expected = oracle(text);
    const { rows, lastPush, recent } = table(read(text));
    expect(expected).toHaveLength(25);
    const last = expected[expected.length - 1]!;
    expect(lastPush.seconds).toBe(last.seconds);
    expect(lastPush.branches.join(' ')).toBe(last.branches);

    // Whole push: the push line's own seconds, never its lanes summed.
    const whole = rows[0]!;
    expect(whole.lane).toBeNull();
    expect(whole.dotSeconds).toBe(last.seconds);
    expect(whole.dotSeconds).not.toBe(last.lanes.reduce((sum, lane) => sum + Number(lane[3]), 0));
    const passes = expected.filter((push) => push.outcome === 'pass').slice(-20).map((push) => push.seconds);
    expect(whole.range).toEqual({ low: Math.min(...passes), high: Math.max(...passes) });

    // Each lane: the last 20 passing runs, skips never among them.
    for (const row of rows.slice(1)) {
      const runs = expected.flatMap((push) => push.lanes).filter((lane) => lane[1] === row.lane && lane[2] === 'pass').map((lane) => Number(lane[3])).slice(-20);
      expect(row.range, row.lane!).toEqual(runs.length >= 2 ? { low: Math.min(...runs), high: Math.max(...runs) } : null);
      const all = expected.flatMap((push) => push.lanes).filter((lane) => lane[1] === row.lane && lane[2] === 'pass');
      expect(row.onePass?.seconds ?? null, row.lane!).toBe(all.length === 1 ? Number(all[0]![3]) : null);
    }

    // Rows: lanes named in the last 20 pushes only; the torn end's 999 s counts nowhere.
    const named = new Set(expected.slice(-20).flatMap((push) => push.lanes.map((lane) => lane[1])));
    expect(new Set(rows.slice(1).map((row) => row.lane))).toEqual(named);
    expect(rows.some((row) => row.lane === 'e2e-smoke')).toBe(false);
    expect(rows.every((row) => row.range === null || row.range.high < 999)).toBe(true);

    // Order: Whole push, ranged lanes by their high end, then the rest by last time and name.
    const ranged = rows.slice(1).filter((row) => row.range);
    expect(ranged.map((row) => row.range!.high)).toEqual([...ranged.map((row) => row.range!.high)].sort((a, b) => b - a));
    expect(rows.slice(1 + ranged.length).every((row) => row.range === null)).toBe(true);

    // Last cells: a skip says skipped with its cause, never a time; a lane absent from the last push says not run.
    const lastOf = (lane: string) => rows.find((row) => row.lane === lane)!.last;
    expect(lastOf('unit')).toEqual({ kind: 'skipped', cause: 'proven' });
    expect(lastOf('scripts')).toEqual({ kind: 'skipped', cause: 'missing' });
    expect(lastOf('rust-fmt')).toEqual({ kind: 'skipped', cause: null });
    expect(lastOf('crates')).toEqual({ kind: 'notRun' });
    expect(rows.find((row) => row.lane === 'crates')!.range).not.toBeNull();
    expect(rows.find((row) => row.lane === 'docs')!.range).toBeNull();

    // Recent pushes: the last 10, newest first, with their own branches.
    expect(recent.map((push) => push.seconds)).toEqual(expected.slice(-10).reverse().map((push) => push.seconds));
    expect(new Set(recent.map((push) => push.branches[0]))).toEqual(new Set(['feat/push-times', 'fix/lane-order', 'docs/lane-budgets']));
    expect(skippedLanes(recent[0]!).map((lane) => [lane.name, lane.cause])).toEqual([
      ['unit', 'proven'],
      ['scripts', 'missing'],
      ['rust-fmt', null],
    ]);
  });

  it('a failed lane and push read as failed with their own times', () => {
    const { rows } = table(read(fixture('failed-lane.tsv')));
    expect(rows[0]!.last).toEqual({ kind: 'failed', seconds: 24 });
    expect(rows.find((row) => row.lane === 'unit')!.last).toEqual({ kind: 'failed', seconds: 14 });
    // A failed run can stop early: it is never in a range.
    expect(rows.find((row) => row.lane === 'unit')!.range).toEqual({ low: 5, high: 8 });
  });

  it('over budget is the push line against its own budget', () => {
    const { rows, lastPush } = table(read(fixture('over-budget.tsv')));
    expect(lastPush.budgetSeconds).toBe(90);
    expect(rows[0]!.last).toEqual({ kind: 'overBudget', seconds: 121 });
  });

  it('keeps several branches and no branch as the push line holds them', () => {
    expect(table(read(fixture('several-branches.tsv'))).lastPush.branches).toEqual(['feat/push-times', 'fix/lane-order', 'chore/bump']);
    const none = table(read(fixture('no-branch.tsv')));
    expect(none.lastPush.branches).toEqual([]);
    expect(none.lastPush.lanes).toEqual([]);
  });

  it('one pass names whether it is the last push\'s own run', () => {
    const { rows } = table(read('lane\ta\tpass\t4\nlane\tb\tskip\t0\npush\t1797296400\tpass\t5\tmain\nlane\ta\tfail\t2\nlane\tb\tskip\t0\npush\t1797296460\tfail\t3\tmain\n'));
    expect(rows.map((row) => [row.lane, row.onePass])).toEqual([
      [null, { seconds: 5, last: false }],
      ['a', { seconds: 4, last: false }],
      ['b', null],
    ]);
  });

  it('lanes with no range sort by last time, then by name', () => {
    const { rows } = table(read('lane\tb\tskip\t0\nlane\ta\tskip\t0\nlane\tc\tpass\t3\nlane\td\tpass\t9\npush\t1797296400\tpass\t9\tmain\n'));
    expect(rows.map((row) => row.lane)).toEqual([null, 'd', 'c', 'a', 'b']);
  });
});
