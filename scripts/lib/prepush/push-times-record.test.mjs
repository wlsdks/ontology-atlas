import assert from 'node:assert/strict';
import test from 'node:test';

import { KEPT_LINES, MAX_LINES, parseSkipped, pushTimesLines, pushedBranches, trimmedRecord } from './push-times-record.mjs';

const INTEGER = /^(0|[1-9]\d*)$/;
const secondsField = (value) => INTEGER.test(value) && Number(value) <= 86_400;

/** Format 1 as a reader applies it: the kind, then the fields that kind requires, in order. */
function parseRecordLine(line) {
  const fields = line.split('\t');
  if (fields[0] === 'lane') {
    const [, name, outcome, seconds, cause] = fields;
    if (fields.length < 4 || !name || [...name].length > 64) return null;
    if (!['pass', 'fail', 'skip'].includes(outcome) || !secondsField(seconds)) return null;
    if (outcome === 'skip' ? seconds !== '0' : cause !== undefined) return null;
    return { kind: 'lane', name, outcome, seconds: Number(seconds), cause: cause ?? null };
  }
  if (fields[0] === 'push') {
    const [, ended, outcome, seconds, branches, budget] = fields;
    if (fields.length < 5 || !INTEGER.test(ended) || !['pass', 'fail'].includes(outcome) || !secondsField(seconds)) return null;
    const names = branches === '-' ? [] : branches.split(' ');
    if (names.length === 0 && branches !== '-') return null;
    if (names.length > 5 || names.some((name) => name === '')) return null;
    if (budget !== undefined && !INTEGER.test(budget)) return null;
    return { kind: 'push', ended: Number(ended), outcome, seconds: Number(seconds), branches: names, budget: budget === undefined ? null : Number(budget) };
  }
  return null;
}

/** Every line of a written block, parsed; a line that does not parse fails the test. */
function parsedBlock(text) {
  assert.ok(text.endsWith('\n'), 'a block ends with a line break');
  return text.slice(0, -1).split('\n').map((line) => {
    const parsed = parseRecordLine(line);
    assert.ok(parsed, `unparseable line: ${JSON.stringify(line)}`);
    return parsed;
  });
}

const PUSH = { ran: [], skipped: [], outcome: 'pass', endedSeconds: 1_765_800_000, seconds: 42, remoteRefs: ['refs/heads/feat/x'], budgetSeconds: 90 };

test('a push writes its lanes, its skips with their cause, then one push line', () => {
  const text = pushTimesLines({
    ...PUSH,
    outcome: 'fail',
    ran: [{ name: 'typecheck', exitCode: 0, seconds: '31' }, { name: 'lint', exitCode: 2, seconds: 4 }],
    skipped: [{ name: 'unit', cause: 'proven' }, { name: 'crates', cause: 'missing' }, { name: 'docs', cause: 'later' }],
  });
  assert.deepEqual(parsedBlock(text), [
    { kind: 'lane', name: 'typecheck', outcome: 'pass', seconds: 31, cause: null },
    { kind: 'lane', name: 'lint', outcome: 'fail', seconds: 4, cause: null },
    { kind: 'lane', name: 'unit', outcome: 'skip', seconds: 0, cause: 'proven' },
    { kind: 'lane', name: 'crates', outcome: 'skip', seconds: 0, cause: 'missing' },
    { kind: 'lane', name: 'docs', outcome: 'skip', seconds: 0, cause: null },
    { kind: 'push', ended: 1_765_800_000, outcome: 'fail', seconds: 42, branches: ['feat/x'], budget: 90 },
  ]);
});

test('a push with no lane writes only its push line, and an unreadable budget is left out', () => {
  assert.equal(pushTimesLines({ ...PUSH, budgetSeconds: Number.NaN }), 'push\t1765800000\tpass\t42\tfeat/x\n');
});

test('a tab, a line break, a path or an over-long name never reaches a line', () => {
  const hostile = ['ty\tpe', 'li\nnt', '../unit', 'a'.repeat(65), '', 'unit 2', 'x\r'];
  const text = pushTimesLines({
    ...PUSH,
    ran: [...hostile.map((name) => ({ name, exitCode: 0, seconds: 1 })), { name: 'scripts', exitCode: 0, seconds: 1 }],
    skipped: hostile.map((name) => ({ name, cause: 'proven' })),
    remoteRefs: ['refs/heads/a\tb', 'refs/heads/c\nd', `refs/heads/${'b'.repeat(256)}`, 'refs/heads/-', 'refs/heads/한글-브랜치'],
  });
  const lines = parsedBlock(text);
  assert.deepEqual(lines.map((line) => line.name ?? line.branches), ['scripts', ['한글-브랜치']]);
  assert.equal(parsedBlock(pushTimesLines({ ...PUSH, ran: [{ name: '가'.repeat(64), exitCode: 0, seconds: 1 }] }))[0].name, '가'.repeat(64));
});

test('seconds outside 0 to 86,400 or unreadable are bounded, and an unknown outcome writes nothing', () => {
  const text = pushTimesLines({
    ...PUSH,
    seconds: 100_000,
    ran: [{ name: 'unit', exitCode: 0, seconds: '-3' }, { name: 'lint', exitCode: 0, seconds: 'x\ty' }, { name: 'crates', exitCode: 0, seconds: 1e9 }],
  });
  assert.deepEqual(parsedBlock(text).map((line) => line.seconds), [0, 0, 86_400, 86_400]);
  assert.equal(pushTimesLines({ ...PUSH, outcome: 'pass\tx' }), null);
  assert.equal(pushTimesLines({ ...PUSH, endedSeconds: Number.NaN }), null);
});

test('branches are the remote branch names a push updates, at most five, or a dash for none', () => {
  assert.equal(pushedBranches(['refs/heads/main']), 'main');
  assert.equal(pushedBranches(['refs/heads/fix/a', 'refs/tags/v1', 'refs/heads/b']), 'fix/a b');
  assert.equal(pushedBranches(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((name) => `refs/heads/${name}`)), 'a b c d e');
  assert.equal(pushedBranches(['refs/tags/v1']), '-', 'a tag-only push');
  assert.equal(pushedBranches([]), '-', 'a push of deletions only');
  assert.equal(pushedBranches(['refs/heads/x', 'refs/heads/x']), 'x');
});

test('the hook\'s skip words keep their cause, and a missing cause reads as none', () => {
  assert.deepEqual(parseSkipped(' unit:proven crates:missing odd'), [
    { name: 'unit', cause: 'proven' }, { name: 'crates', cause: 'missing' }, { name: 'odd', cause: '' },
  ]);
});

test('past 1,200 lines the record keeps its last 1,000', () => {
  const lines = (count) => Array.from({ length: count }, (_, index) => `push\t${index}\tpass\t1\t-\n`).join('');
  assert.equal(trimmedRecord(lines(MAX_LINES)), null);
  const kept = trimmedRecord(lines(MAX_LINES + 1));
  assert.equal(kept, lines(MAX_LINES + 1).split('\n').slice(MAX_LINES + 1 - KEPT_LINES).join('\n'));
  assert.equal(kept.split('\n').length - 1, KEPT_LINES);
  assert.ok(kept.startsWith(`push\t${MAX_LINES + 1 - KEPT_LINES}\t`));
});

test('a trim never leaves part of a push\'s lane lines at the top of the file', () => {
  const group = (index) => `lane\ttypecheck\tpass\t${index}\nlane\tlint\tpass\t${index}\npush\t${index}\tpass\t1\t-\n`;
  const groups = Array.from({ length: 401 }, (_, index) => group(index)).join('');
  const kept = trimmedRecord(groups);
  const first = kept.split('\n').slice(0, 3);
  assert.deepEqual(first, group(68).split('\n').slice(0, 3), 'the first group holds exactly the lane lines its push wrote');
  assert.equal(kept.split('\n').length - 1, 999);
  assert.ok(kept.endsWith(group(400)));
  const aligned = trimmedRecord(`${groups.slice(0, -group(400).length)}push\t400\tpass\t1\t-\n`);
  assert.equal(aligned.split('\n').length - 1, KEPT_LINES, 'a block that starts a group keeps all 1,000 lines');
  assert.ok(aligned.startsWith(group(67)));
});

test('a trim keeps the push just appended even when no whole push precedes it', () => {
  const ours = 'lane\tunit\tpass\t3\npush\t9\tpass\t4\tmain\n';
  const orphans = 'lane\tlint\tpass\t1\n'.repeat(MAX_LINES);
  assert.equal(trimmedRecord(`${orphans}${ours}`, { appendedLines: 2 }), ours);
});

test('a file\'s end read from inside it drops its cut first line and trims at any count', () => {
  const ours = 'lane\tunit\tpass\t3\npush\t9\tpass\t4\tmain\n';
  const tail = `t\t2\tpass\t1\t-\npush\t3\tpass\t1\t-\nlane\tlint\tpass\t1\npush\t4\tpass\t1\t-\n${ours}`;
  assert.equal(trimmedRecord(tail, { appendedLines: 2, fromTail: true }), `lane\tlint\tpass\t1\npush\t4\tpass\t1\t-\n${ours}`);
  const cutLaneNamedPush = `push\tpass\t1\nlane\tb\tpass\t1\npush\t5\tpass\t1\t-\n${ours}`;
  assert.equal(trimmedRecord(cutLaneNamedPush, { appendedLines: 2, fromTail: true }), ours, 'a cut line that reads as a push line ends no push');
});
