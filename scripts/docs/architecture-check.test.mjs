import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AT_LEAST, check, citedBudgetProblems, countProblems, enforcedRowProblems, joinedLines, jointProblems, LARGEST_CRATE, lintIds, listed, overfullCrates, ownerStatements, packageProblems, partProblems, plannedRowProblems, printedIdProblems, printedIds, reviewRowProblems, ruleText, rulebookRows, sliceStates, unprovenScripts } from './architecture-check.mjs';
import { cutFrom } from '../lib/area-crates.mjs';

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
  const figures = (line, ...table) => `${line}\n\n| Area | enforced | ratcheted | planned | review | withdrawn | All |\n|---|---|---|---|---|---|---|\n${table.join('\n')}\n\n${rulebook(row('R-ERR-1', 'errors.md', 'enforced'), row('R-ERR-2', 'errors.md'), row('I1', 'errors.md'))}`;
  const line = '3 rows: 1 enforced, 0 ratcheted, 2 planned, 0 review, 0 withdrawn';
  const [err, invariant] = ['| ERR | 1 | 0 | 1 | 0 | 0 | 2 |', '| invariant | 0 | 0 | 1 | 0 | 0 | 1 |'];
  assert.deepEqual(countProblems(figures(line, err, invariant)), []);
  only(countProblems(figures(line.replace('1 enforced', '0 enforced'), err, invariant)), /rulebook\.md:1: the count line says 3 rows: 0 enforced.* and the rows are 3 rows: 1 enforced/);
  only(countProblems(figures(line, err.replace('1 | 0 | 1', '0 | 0 | 2'), invariant)), /rulebook\.md:5: the row of ERR says 0 \| 0 \| 2 \| 0 \| 0 \| 2, and the rows are 1 \| 0 \| 1 \| 0 \| 0 \| 2/);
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
  const problems = (checks, found) => enforcedRowProblems(rows, checks, found);
  assert.deepEqual(problems(printed, lints('"warn"')), []);
  assert.deepEqual(problems(printed, lints('{ level = "deny", priority = 1 }', { denies: true })), []);

  only(problems({}, lints('"warn"')), /^\[R-CHECK-1\] I1 is enforced and no check prints its id/);
  only(problems(printed, lints('"warn"', { reason: 'ask first' })), /R-ERR-2 is enforced and no check prints its id/);
  const off = problems(printed, lints('"allow"'));
  assert.match(off[0], /R-ERR-1 is named beside a lint that holds nothing: the lint `unwrap_used` is at level allow/);
  assert.match(off[1], /R-ERR-1 is enforced and no check prints its id/);
  assert.match(problems(printed, lints('"warn"', { denies: false }))[0], /at level warn and the lint command does not deny warnings/);
  only(enforcedRowProblems(rows.filter(({ id }) => id !== 'R-ERR-2'), printed, lints('"warn"')), /a lint names `\[R-ERR-2\]`, which the rulebook does not hold/);
});

test('R-CHECK-1: a ratcheted rule is named by a check too', () => {
  const rows = rulebookRows(rulebook(row('I1', 'errors.md', 'ratcheted: a list')));
  assert.deepEqual(enforcedRowProblems(rows, { 'a.rs': says('I1') }, []), []);
  only(enforcedRowProblems(rows, {}, []), /^\[R-CHECK-1\] I1 is ratcheted and no check prints its id/);
});

const SLICES = `### 2.1 How each slice stands

| State | Slices | Rules still owed |
|---|---|---|
| built | S01, S05 (S05a and S05b) | |
| built in part | S10 | S10: I1 |
| not started | S16, Refit-1 | |
| refused | S07 | |
`;

test('R-CHECK-1: a planned rule waits for a slice that can still bring it, or for a first event', () => {
  const slices = sliceStates(SLICES);
  assert.deepEqual([...slices.keys()], ['S01', 'S05', 'S05a', 'S05b', 'S10', 'S16', 'Refit-1', 'S07']);
  const problems = (state, id = 'R-ERR-1') => plannedRowProblems(rulebookRows(rulebook(row(id, 'errors.md', state), ...(id === 'I1' ? [] : [row('I1', 'errors.md')]))), slices);
  for (const state of ['planned, S16', 'planned, Refit-1', 'enforced for a, built with S01; the rest planned, S16', 'planned, the first slice that sends one', 'enforced', 'review']) assert.deepEqual(problems(state), [], state);
  only(problems('planned, S01'), /^\[R-CHECK-1\] R-ERR-1 is planned for S01, which is built .*say `review` or `withdrawn`/);
  only(problems('enforced for a; planned for b: S05b'), /R-ERR-1 is planned for S05b, which is built/);
  only(problems('planned, S16 (a), S07 (b)'), /R-ERR-1 is planned for S07, which is refused/);
  only(problems('planned, S10'), /R-ERR-1 is planned for S10, which is built and does not owe it/);
  only(problems('planned, S99'), /R-ERR-1 is planned for S99, which has no state/);
  only(problems('planned, Refit-9'), /R-ERR-1 is planned for Refit-9, which has no state/);
  only(problems('planned, no check can hold it'), /R-ERR-1 is planned and names no slice and no first event/);
  only(problems('enforced', 'I1'), /S10 is said to owe I1, whose row does not wait for it: take I1 off/);
  only(plannedRowProblems([], sliceStates(SLICES.replace('| refused |', '| done |'))).filter((problem) => !/owe/.test(problem)), /S07 has the state `done`, which is none of built/);
});

test('R-CHECK-1: a rule held by review says why', () => {
  const rows = (mechanism) => rulebookRows(rulebook(row('I1', 'errors.md', 'review').replace('| suite |', `| ${mechanism} |`)));
  assert.deepEqual(reviewRowProblems(rows('review: no lint can tell')), []);
  only(reviewRowProblems(rows('suite')), /^\[R-CHECK-1\] I1 is held by review and its mechanism does not say why/);
  assert.deepEqual(listed(rows('review: no lint can tell'), 'review'), ['I1: review: no lint can tell']);
  assert.deepEqual(listed(rulebookRows(files()[RULEBOOK]), 'S10'), ['R-ERR-1: planned, S10', 'R-ERR-2: planned, S10', 'I1: planned, S10']);
});

const lists = ({ commands = ['old'], area_edges = ['git-review -> git-calls', 'work-screen -> git-calls'], shell_commands = [] } = {}) =>
  Object.entries({ commands, shell_commands, area_edges }).map(([list, names]) => `${list} = [\n${names.map((name) => `    "${name}",\n`).join('')}]\n`).join('\n');

test('R1: a line that joins a closed list of shrinking-lists.toml is refused', () => {
  const joined = (after, checks = {}) => joinedLines(lists(), lists(after), checks);
  assert.deepEqual(joined({ commands: [] }), []);
  only(joined({ commands: ['old', 'new_one'] }), /^\[R1\] `new_one` joined `commands` of .*pnpm operation:new/);
  only(joined({ commands: ['new_one'] }), /^\[R1\]/);
  assert.deepEqual(joinedLines(null, lists({ commands: ['new_one'] }), {}), [], 'with nothing to compare with it says nothing');
});

test('T16: a shell command joins only when its signature takes the window or the app', () => {
  const file = 'src-tauri/src/app_shell/tray.rs';
  const joined = (source, before = lists()) => joinedLines(before, lists({ shell_commands: ['tray_shown'] }), { [file]: `#[tauri::command]\npub fn tray_shown${source}` });
  assert.deepEqual(joined('<R: Runtime>(app: tauri::AppHandle<R>) -> bool { true }'), []);
  assert.deepEqual(joined('(\n    window: WebviewWindow,\n) -> bool { true }'), []);
  only(joined('(name: String) -> bool { true }'), /^\[T16\] `tray_shown` joined `shell_commands` of .*pnpm operation:new/);
  only(joined('(name: String) -> bool { let app: AppHandle = here(); true }'), /^\[T16\]/);
  only(joinedLines(lists(), lists({ shell_commands: ['tray_shown'] }), {}), /^\[T16\]/);
  assert.deepEqual(joined('() {}', lists().split('\nshell_commands')[0]), [], 'a base from before the list');
});

test('R17: an edge between area crates that joins its list is refused', () => {
  const joined = (area_edges, before = lists()) => joinedLines(before, lists({ area_edges }), {});
  const had = ['git-review -> git-calls', 'work-screen -> git-calls'];
  assert.deepEqual(joined(had.slice(1)), []);
  only(joined([...had, 'work-screen -> git-review']), /^\[R17\] `work-screen -> git-review` joined `area_edges` of .*have the root pass it in/);
  assert.deepEqual(joined(had.map((edge) => edge.replace('work-screen', 'running-work'))), [], 'a crate that left under another name');
  only(joined([...had.map((edge) => edge.replace('work-screen', 'running-work')), 'running-work -> git-review']), /^\[R17\] `running-work -> git-review`/);
  assert.deepEqual(joined([...had, 'work-screen -> git-review'], lists().split('\narea_edges')[0]), [], 'a base from before the list');
  only(joined(had.slice(1), lists({ area_edges: [] })), /^\[R17\]/);
});

const PARTS = { 'git-history': 'git-review', 'stopped-merge': 'git-review' };

test('R17: a part of an area opens what the area had, and nothing to a third one', () => {
  const had = ['git-review -> git-calls', 'gray-area -> git-review', 'work-screen -> git-calls'];
  const joined = (come, parts = PARTS) => joinedLines(lists({ area_edges: had }), lists({ area_edges: [...had, ...come] }), {}, parts);
  const opened = ['git-history -> git-calls', 'gray-area -> git-history', 'stopped-merge -> git-review'];
  assert.deepEqual(joined(opened), []);
  assert.equal(joined(opened, {}).length, 3, 'without `cut_from` each is refused');
  only(joined(['work-screen -> git-history']), /^\[R17\] `work-screen -> git-history` joined/);
  only(joined(['git-history -> work-screen']), /^\[R17\] `git-history -> work-screen` joined/);
  only(joined(['work-screen -> git-review']), /^\[R17\] `work-screen -> git-review` joined/);
  only(joined(['git-history -> workarounds']), /^\[R17\] `git-history -> workarounds` joined/);
  const later = lists({ area_edges: ['git-review -> git-calls', 'git-history -> git-calls', 'gray-area -> git-history'] });
  assert.deepEqual(joinedLines(later, lists({ area_edges: ['git-review -> git-calls', 'gray-area -> stopped-merge'] }), {}, PARTS), [], 'a base that has the parts');
});

test('R17: `cut_from` names an area that exists and is no part itself', () => {
  const problems = (parts) => partProblems(parts, ['git-review', 'git-history', 'stopped-merge'], lists({ area_edges: [] }));
  assert.deepEqual(problems(PARTS), []);
  only(problems({ ...PARTS, 'git-history': 'git-screens' }), /^\[R17\] `git-history` states `cut_from = "git-screens"`, which is no area crate/);
  only(problems({ ...PARTS, 'stopped-merge': 'git-history' }), /^\[R17\] `stopped-merge` states `cut_from = "git-history"`, itself a part of `git-review`/);
});

test('R17: no area names a part above it, and no two parts stand on each other', () => {
  const problems = (area_edges, parts = PARTS) => partProblems(parts, ['git-review', ...Object.keys(parts)], lists({ area_edges }));
  const merge = 'stopped-merge -> git-review';
  assert.deepEqual(problems([merge, 'git-review -> git-history']), [], 'a part below it may be named');
  only(problems([merge, 'git-review -> stopped-merge']), /^\[R17\] `git-review` names its part `stopped-merge`, which stands on `git-review`/);
  only(problems([merge, 'git-review -> git-history', 'git-history -> stopped-merge']), /^\[R17\] `git-review` names its part `git-history`, which stands on/);
  only(problems(['git-history -> stopped-merge', 'stopped-merge -> git-history']), /^\[R17\] the parts `git-history` and `stopped-merge` of `git-review` stand on each other/);
});

test('T26: an area crate over its size takes no new file, and any edit', () => {
  const [lib, half, come] = ['src/lib.rs', 'tests/half.rs', 'src/come.rs'].map((file) => `src-tauri/crates/git-review/${file}`);
  const of = (lines) => '\n'.repeat(lines);
  const problems = (checks, before = [lib, half], areas = ['git-review']) => overfullCrates(before, checks, areas);
  const full = { [lib]: of(LARGEST_CRATE), [half]: of(1) };
  only(problems({ ...full, [come]: of(1) }), /^\[T26\] `git-review` has 30002 lines with its tests, over 30000, and takes no new file: \S+src\/come\.rs\. /);
  assert.deepEqual(problems({ ...full, [half]: of(500) }), [], 'an edit that makes it larger');
  assert.deepEqual(problems({ [lib]: of(LARGEST_CRATE), [come]: of(1) }), [], 'a file under a new name');
  assert.deepEqual(problems({ [lib]: of(LARGEST_CRATE - 2), [half]: of(1), [come]: of(1) }), [], 'a crate at its size');
  only(problems(full, []), /^\[T26\]/);
  assert.deepEqual(problems(full, null), [], 'with nothing to compare with it says nothing');
  assert.deepEqual(problems(full, [lib], ['git-calls']), [], 'a crate that is no area');
});

test('`cut_from` is read under the table of Atlas alone', () => {
  const manifest = (table) => `[package]\nname = "a"\n\n[${table}]\nkind = "area"\ncut_from = "git-review"\n\n[lib]\n`;
  assert.equal(cutFrom(manifest('package.metadata.atlas')), 'git-review');
  assert.equal(cutFrom(manifest('package.metadata.other')), undefined);
});

test('R1: a command that takes a turn of a repository joins the list', () => {
  const file = (body, place = 'src-tauri/src/git/new_one.rs') => ({ [place]: `#[tauri::command]\npub async fn new_one() { ${body} }\n#[tauri::command]\nfn next() { Turns::of_the_app() }\n` });
  const joined = (checks) => joinedLines(lists(), lists({ commands: ['old', 'new_one'] }), checks);
  assert.deepEqual(joined(file('run_blocking(|| Turns::of_the_app().wait([]))')), []);
  only(joined(file('')), /^\[R1\]/);
  const cut = 'src-tauri/crates/granted-vault/src/new_one.rs';
  assert.deepEqual(joined(file('run_blocking(|| Turns::of_the_app().wait([]))', cut)), [], 'in a crate cut from the app');
});

test('a row whose message is that of another rule is held by the check that prints that one', () => {
  const rows = rulebookRows(rulebook(row('I1', 'errors.md', 'enforced').replace('"[I1] a \\| b"', 'that of T1: "a line is missing"')));
  assert.deepEqual(enforcedRowProblems(rows, { 'a.rs': says('T1') }, []), []);
  only(enforcedRowProblems(rows, { 'a.rs': says('T2') }, []), /I1 is enforced and no check prints its id: .* with `\[T1\] `/);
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
