import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AT_LEAST, check, enforcedRowProblems, jointProblems, lintIds, ownerStatements, packageProblems, printedIdProblems, printedIds, ruleText, rulebookRows, unprovenScripts } from './architecture-check.mjs';

const RULEBOOK = 'docs/architecture/detail/rulebook.md';
const ERRORS = 'docs/architecture/detail/errors.md';
const README = 'docs/architecture/README.md';

const row = (id, link, state = 'planned, S10') => `| ${id} | [the owner](${link}) | suite | "[${id}] a \\| b" | ${state} | all |`;
const rulebook = (...rows) => `# The rulebook\n\n| Area | enforced |\n|---|---|\n| ERR | 1 |\n\n| Id | Owner statement | Mechanism | Failure message | State | Binds |\n|---|---|---|---|---|---|\n${rows.join('\n')}\n\nAfter.\n`;

/** One rule in each of the three forms an owner states it in, and the row of each. */
const files = () => ({
  [RULEBOOK]: rulebook(row('R-ERR-1', 'errors.md'), row('R-ERR-2', 'errors.md#two'), row('I1', '../README.md')),
  [ERRORS]: 'Why so. **R-ERR-1. A failure has\na code.** *Why.* A person looks it up, as **R-ERR-1** says.\n\n### R-ERR-2. A code is unique\n',
  [README]: '| **I1** | **A fact has one owner.** Others ask | a lint |\n',
});

/** A check's message as its source spells it. No id stands whole after a quote here, or this file would count as the check. */
const says = (id) => `fail("${'['}${id}] a message")`;

const only = (problems, says) => {
  assert.equal(problems.length, 1, problems.join('\n'));
  assert.match(problems[0], says);
};

test('each rule with one owner statement and one row passes, and the id tables are the only rows read', () => {
  assert.deepEqual(packageProblems(files()), []);
  assert.deepEqual(rulebookRows(files()[RULEBOOK]).map(({ id, owner, state }) => [id, owner, state]), [
    ['R-ERR-1', ERRORS, 'planned'],
    ['R-ERR-2', ERRORS, 'planned'],
    ['I1', README, 'planned'],
  ]);
});

test('an id that is only cited in bold is no statement', () => {
  assert.deepEqual(ownerStatements('**T21** gains a case. **I15**\'s test runs twice.\n## I2. A finding\n'), []);
});

test('a statement with no row, a row with no statement and a rule stated twice each fail', () => {
  const unlisted = files();
  unlisted[ERRORS] += '\n**R-ERR-3. A third.**\n';
  only(packageProblems(unlisted), /errors\.md:6: R-ERR-3 is stated here and has no row/);

  const unstated = files();
  unstated[ERRORS] = unstated[ERRORS].replace('### R-ERR-2.', '## R-ERR-2.');
  only(packageProblems(unstated), /rulebook\.md:10: R-ERR-2 names no owner statement: docs\/architecture\/detail\/errors\.md/);

  const elsewhere = files();
  elsewhere[RULEBOOK] = elsewhere[RULEBOOK].replace('(../README.md)', '(errors.md)');
  only(packageProblems(elsewhere), /I1 names no owner statement/);

  const twice = files();
  twice[README] += '\n**R-ERR-1. A failure has a code.**\n';
  only(packageProblems(twice), /errors\.md:1: R-ERR-1 is stated in docs\/architecture\/README\.md:3 too|README\.md:3: R-ERR-1 is stated in .*errors\.md:1 too/);
});

test('a row of another shape and a second row of a rule fail', () => {
  const shapeless = files();
  shapeless[RULEBOOK] = shapeless[RULEBOOK].replace('planned, S10 | all |\n\nAfter', 'soon | all |\n\nAfter');
  assert.match(packageProblems(shapeless)[0], /`I1` is not a row of six cells with an id and one of the states/);
  const doubled = files();
  doubled[RULEBOOK] = doubled[RULEBOOK].replace('\n\nAfter', `\n${row('I1', '../README.md')}\n\nAfter`);
  only(packageProblems(doubled), /I1 has two rows/);
});

const joints = (rows, full) => `## 2. The joints\n\n| # | The joint | What | Who | Status | Shown by | Replaced by |\n|---|---|---|---|---|---|---|\n${rows.map(([id, status]) => `| ${id} | a and b | x | y | ${status} | z | w |`).join('\n')}\n\n## 3. The full rows\n\n${full.map((id) => `### ${id}. A and b\n`).join('\n')}\n## 4. Checks\n\n### J9. Not a full row\n`;

test('R-JOINT-1: a joint has a status and a full row, and a full row has a joint', () => {
  const statuses = [['J1', '**shown**'], ['J2', '**shown on macOS**'], ['J3', '**accepted risk** (A18); shown on macOS']];
  assert.deepEqual(jointProblems(joints(statuses, ['J1', 'J2', 'J3'])), { count: 3, problems: [] });
  const message = /^\[R-JOINT-1\] a new joint has no row: add it to detail\/joints\.md with its status: /;
  for (const [text, missing] of [
    [joints(statuses, ['J1', 'J2']), /J3 has no full row in section 3$/],
    [joints([...statuses, ['J4', '']], ['J1', 'J2', 'J3', 'J4']), /J4 has no status in section 2/],
    [joints([['J1', '**accepted risk**']], ['J1']), /J1 has no status in section 2/],
    [joints(statuses, ['J1', 'J2', 'J3', 'J4']), /J4 has no row in section 2$/],
  ]) {
    const { problems } = jointProblems(text);
    only(problems, message);
    only(problems, missing);
  }
});

test('R-CHECK-1: an id a check prints is in the rulebook', () => {
  const unknown = ['R', 'NAME', '40'].join('-');
  const rows = rulebookRows(files()[RULEBOOK]);
  const checks = { 'a.rs': `${says('R-ERR-1')};\n// [${unknown}] in prose\n`, 'b.mjs': `\n${says(unknown)};` };
  only(printedIdProblems(rows, checks), new RegExp(`^\\[R-CHECK-1\\] check prints \`\\[${unknown}\\]\`, which the rulebook does not hold: b\\.mjs:2$`));
  assert.deepEqual(printedIds('const pair = list[I1] ; [T1] => `${x[C1]} `').map(({ id }) => id), []);
});

const lints = (unwrap, { denies = true, reason = '[R-ERR-2] ask first' } = {}) =>
  lintIds({
    manifest: `[workspace.lints.clippy]\nunwrap_used = ${unwrap} # [R-ERR-1]\n\n[dependencies]\nserde = "1" # [I1]\n`,
    clippy: `disallowed-types = [\n  { path = "a", reason = "b" },\n]\ndisallowed-methods = [\n  { path = "c", reason = "${reason}" },\n]\n`,
    denies,
  });

test('R-CHECK-1: an enforced rule is named by a check that prints it or a lint that is on', () => {
  const rows = rulebookRows(rulebook(...['R-ERR-1', 'R-ERR-2', 'I1'].map((id) => row(id, 'errors.md', 'enforced (`a.rs`)')), row('I2', 'errors.md')));
  const printed = { 'tests/a.test.ts': says('I1') };
  const problems = (checks, found, waiting = {}) => enforcedRowProblems(rows, checks, found, waiting);
  assert.deepEqual(problems(printed, lints('"warn"')), []);
  assert.deepEqual(problems(printed, lints('{ level = "deny", priority = 1 }', { denies: true })), []);

  only(problems({}, lints('"warn"')), /^\[R-CHECK-1\] I1 is enforced and no check prints its id/);
  only(problems(printed, lints('"warn"', { reason: 'ask first' })), /R-ERR-2 is enforced and no check prints its id/);
  const off = problems(printed, lints('"allow"'));
  assert.match(off[0], /R-ERR-1 is named beside a lint that holds nothing: the lint `unwrap_used` is at level allow/);
  assert.match(off[1], /R-ERR-1 is enforced and no check prints its id/);
  assert.match(problems(printed, lints('"warn"', { denies: false }))[0], /at level warn and the lint command does not deny warnings/);
  only(enforcedRowProblems(rows.filter(({ id }) => id !== 'R-ERR-2'), printed, lints('"warn"'), {}), /a lint names `\[R-ERR-2\]`, which the rulebook does not hold/);
});

test('an id that waits for a file leaves the list once it is printed or its rule is not enforced', () => {
  const rows = rulebookRows(rulebook(row('I1', 'errors.md', 'enforced'), row('I2', 'errors.md')));
  assert.deepEqual(enforcedRowProblems(rows, {}, [], { I1: 'a file' }), []);
  only(enforcedRowProblems(rows, { 'a.rs': says('I1') }, [], { I1: 'a file' }), /I1 is in ID_NOT_PRINTED_YET and waits for nothing/);
  only(enforcedRowProblems(rows, { 'a.rs': says('I1') }, [], { I2: 'a file' }), /I2 is in ID_NOT_PRINTED_YET and waits for nothing/);
});

test('R-TEST-14: a check script that names a rule has a test beside it that names it', () => {
  const script = { 'scripts/a.mjs': says('I1'), 'tests/b.test.ts': says('I2') };
  only(unprovenScripts(script), /^\[R-TEST-14\] check `scripts\/a\.mjs` names I1 and no test beside it does/);
  assert.deepEqual(unprovenScripts({ ...script, 'scripts/a.test.mjs': 'the planted case of I1' }), []);
});

test('R-TEST-14: a walk that read nothing fails instead of passing', () => {
  const { problems } = check({}, {}, []);
  const idle = problems.filter((problem) => /^\[R-TEST-14\] check `architecture:check` read only 0 /.test(problem));
  assert.equal(idle.length, Object.keys(AT_LEAST).length);
});

test('--rule prints the sentence from its owner', () => {
  assert.equal(ruleText(files(), 'R-ERR-1'), `R-ERR-1. A failure has a code.\n${ERRORS}:1 (planned; row: ${RULEBOOK}:9)`);
  assert.match(ruleText(files(), 'I1'), /^I1\. A fact has one owner\. Others ask\n/);
  assert.equal(ruleText(files(), 'R-ERR-9'), null);
});
