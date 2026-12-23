import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AT_LEAST, check, citedBudgetProblems, countProblems, enforcedRowProblems, ID_NOT_PRINTED_YET, jointProblems, lintIds, ownerStatements, packageProblems, printedIdProblems, printedIds, ruleText, rulebookRows, unprovenScripts } from './architecture-check.mjs';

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

  const referred = files();
  referred[README] += '\n| Rule | Why |\n|---|---|\n| **I1** | as above |\n';
  only(packageProblems(referred), /README\.md:5: I1 is stated in .*README\.md:1 too, and a rule has one owner: if this only refers to the rule, take the bold off the id/);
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
  only(printedIdProblems(rows, checks), new RegExp(`^\\[R-CHECK-1\\] check prints \`\\[${unknown}\\]\`, which the rulebook does not hold: b\\.mjs:2\\. Give the rule its row; where the text is data`));
  assert.deepEqual(printedIds('const pair = list[I1] ; [T1] => `${x[C1]} `').map(({ id }) => id), []);
});

test('R-CHECK-1: a text the code compares with, cites or comments on is no print', () => {
  const text = `${'['}I1] a message`;
  for (const data of [
    `assert!("${text}".starts_with("${'['}I1] "));`,
    `const cited = '${text}';\nparse(cited);`,
    `for (const line of ['${text}']) parse(line);`,
    `// expect(held, '${text}').toBe(true);`,
    `/**\n * '${text}'\n */`,
  ]) assert.deepEqual(printedIds(data), [], data);
  for (const print of [
    `assert!(held, "${text}");`,
    `expect(held, '${text}').toBe(true);`,
    `result.expect_err("${text}");`,
    `const UNLISTED: &str = "${text}";\nformat!("{UNLISTED}: a file")`,
    `const SAID = '${text}';\nexpect(held, SAID).toBe(true);`,
    `return [\`${text}\`];`,
  ]) assert.deepEqual(printedIds(print).map(({ id }) => id), ['I1'], print);
});

test('the count line and the table by area are the figures of the rows', () => {
  const figures = (line, ...table) => `${line}\n\n| Area | enforced | ratcheted | planned | withdrawn | All |\n|---|---|---|---|---|---|\n${table.join('\n')}\n\n${rulebook(row('R-ERR-1', 'errors.md', 'enforced'), row('R-ERR-2', 'errors.md'), row('I1', 'errors.md'))}`;
  const line = '3 rows: 1 enforced, 0 ratcheted, 2 planned, 0 withdrawn';
  const [err, invariant] = ['| ERR | 1 | 0 | 1 | 0 | 2 |', '| invariant | 0 | 0 | 1 | 0 | 1 |'];
  assert.deepEqual(countProblems(figures(line, err, invariant)), []);
  only(countProblems(figures(line.replace('1 enforced', '0 enforced'), err, invariant)), /rulebook\.md:1: the count line says 3 rows: 0 enforced.* and the rows are 3 rows: 1 enforced/);
  only(countProblems(figures(line, err.replace('1 | 0 | 1', '0 | 0 | 2'), invariant)), /rulebook\.md:5: the row of ERR says 0 \| 0 \| 2 \| 0 \| 2, and the rows are 1 \| 0 \| 1 \| 0 \| 2/);
  only(countProblems(figures(line, err)), /the table by area has no row of invariant/);
  only(countProblems(figures('', err, invariant)), /has no count line/);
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

test('a row whose message is that of another rule is held by the check that prints that one', () => {
  const rows = rulebookRows(rulebook(row('I1', 'errors.md', 'enforced').replace('"[I1] a \\| b"', 'that of T1: "a line is missing"')));
  assert.deepEqual(enforcedRowProblems(rows, { 'a.rs': says('T1') }, [], {}), []);
  only(enforcedRowProblems(rows, { 'a.rs': says('T2') }, [], {}), /I1 is enforced and no check prints its id: .* with `\[T1\] `/);
});

test('an id that waits for its tests leaves the list once it is printed or its rule is not enforced', () => {
  const rows = rulebookRows(rulebook(row('I1', 'errors.md', 'enforced'), row('I2', 'errors.md')));
  const waits = { file: 'a.rs', tests: ['quit_ends'] };
  const holding = '    #[test]\n    fn quit_ends() {}\n';
  assert.deepEqual(enforcedRowProblems(rows, { 'a.rs': holding }, [], { I1: waits }), []);
  only(enforcedRowProblems(rows, { 'a.rs': `${holding}${says('I1')}` }, [], { I1: waits }), /I1 is in ID_NOT_PRINTED_YET and waits for nothing/);
  only(enforcedRowProblems(rows, { 'a.rs': `${holding}${says('I1')}` }, [], { I2: waits }), /I2 is in ID_NOT_PRINTED_YET and waits for nothing/);
});

test('an id that waits for its tests loses its exception with them', () => {
  const rows = rulebookRows(rulebook(row('I1', 'errors.md', 'enforced')));
  const found = (text, waits = { file: 'a.rs', tests: ['quit_ends'] }) => enforcedRowProblems(rows, { 'a.rs': text }, [], { I1: waits });
  for (const gone of ['', 'fn quit_ends() {}\n', '// #[test]\nfn quit_ends() {}\n', '#[test]\n#[ignore]\nfn quit_ends() {}\n', '#[test]\nfn quit_ends_late() {}\n']) {
    only(found(gone), /^\[R-CHECK-1\] I1 is in ID_NOT_PRINTED_YET and its tests quit_ends no longer run in a\.rs/);
  }
  assert.deepEqual(found('#[test]\n#[cfg(unix)]\nfn quit_ends() {}\n'), []);
  only(found('', 'later'), /I1 is in ID_NOT_PRINTED_YET and names no file with the tests that hold it/);
});

test('ID_NOT_PRINTED_YET only shrinks: a removal lowers this count, and nothing raises it', () => {
  assert.equal(Object.keys(ID_NOT_PRINTED_YET).length, 1);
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

test('R-NAME-18: a limit cites a budget that exists', () => {
  const found = (text, file = 'src-tauri/crates/a/src/limits.rs') => citedBudgetProblems('| **Q3** | one listing |', { [file]: text });
  assert.deepEqual(found('const A: u8 = 1; // Q3\nconst B: u8 = 1; // not a budget: it ends a loop'), []);
  only(found('const A: u8 = 1; // Q3\nconst B: u8 = 1; // Q4'), /limits\.rs:2 cites Q4/);
  assert.deepEqual(found('const A: u8 = 1; // Q4', 'src-tauri/src/other.rs'), []);
});

test('--rule prints the sentence from its owner', () => {
  assert.equal(ruleText(files(), 'R-ERR-1'), `R-ERR-1. A failure has a code.\n${ERRORS}:1 (planned; row: ${RULEBOOK}:9)`);
  assert.match(ruleText(files(), 'I1'), /^I1\. A fact has one owner\. Others ask\n/);
  assert.equal(ruleText(files(), 'R-ERR-9'), null);
});
