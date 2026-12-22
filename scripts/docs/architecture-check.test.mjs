import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AT_LEAST, check, jointProblems, ownerStatements, packageProblems, printedIdProblems, printedIds, ruleText, rulebookRows } from './architecture-check.mjs';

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
  const checks = { 'a.rs': `const M: &str = "[R-ERR-1] a code";\n// [${unknown}] in prose\n`, 'b.mjs': `\nfail('[${unknown}] name it');` };
  only(printedIdProblems(rows, checks), new RegExp(`^\\[R-CHECK-1\\] check prints \`\\[${unknown}\\]\`, which the rulebook does not hold: b\\.mjs:2$`));
  assert.deepEqual(printedIds('const pair = list[I1] ; [T1] => `${x[C1]} `').map(({ id }) => id), []);
});

test('R-TEST-14: a walk that read nothing fails instead of passing', () => {
  const { problems } = check({}, {});
  assert.equal(problems.length, Object.keys(AT_LEAST).length);
  for (const problem of problems) assert.match(problem, /^only 0 .* were read/);
});

test('--rule prints the sentence from its owner', () => {
  assert.equal(ruleText(files(), 'R-ERR-1'), `R-ERR-1. A failure has a code.\n${ERRORS}:1 (planned; row: ${RULEBOOK}:9)`);
  assert.match(ruleText(files(), 'I1'), /^I1\. A fact has one owner\. Others ask\n/);
  assert.equal(ruleText(files(), 'R-ERR-9'), null);
});
