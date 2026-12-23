#!/usr/bin/env node
// Checks the design package in docs/architecture/ against its own rulebook: section 5 of
// detail/rulebook.md (each rule has one owner statement and one row), R-JOINT-1 of detail/joints.md,
// and R-CHECK-1 of detail/conventions.md: each id a check prints is in the rulebook, and each rule
// the rulebook calls enforced is named by the check or the lint that holds it.
//
//   pnpm architecture:check
//   pnpm architecture:check -- --rule R-PERS-1     # the rule's sentence, from its owner file

import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { RUST_LINT_COMMAND } from '../lib/check-rules/desktop.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PACKAGE = 'docs/architecture';
const RULEBOOK = `${PACKAGE}/detail/rulebook.md`;
const JOINTS = `${PACKAGE}/detail/joints.md`;
const BUDGETS = `${PACKAGE}/quality-and-budgets.md`;

/** Fewer than these mean the walk or a table's shape broke, not that the package is clean. */
export const AT_LEAST = Object.freeze({ files: 25, rows: 250, joints: 16, checkFiles: 1_000 });

/**
 * Enforced rules whose tests cannot print the id yet, each with those tests, so the rule loses its
 * exception when they go. An entry leaves with the change that adds the id, and the test beside this
 * file holds how many are left; none is added.
 */
export const ID_NOT_PRINTED_YET = Object.freeze({
  // Open branches change this file; S05 gives the tests the id with each stage its bound.
  'R-LIFE-2': {
    file: 'src-tauri/src/lib.rs',
    tests: ['exit_stops_agents_and_waits_for_running_work', 'a_non_exit_event_leaves_work_running', 'the_event_loop_routes_every_event_through_the_shutdown_path'],
  },
});

const MANIFEST = 'src-tauri/Cargo.toml';
const CLIPPY = 'src-tauri/clippy.toml';

const ID = String.raw`(?:R-[A-Z]+-\d+|[CIRT]\d+)`;
const STATES = ['enforced', 'ratcheted', 'planned', 'withdrawn'];
const JOINT_STATUS = /^\*\*(?:shown\b|accepted risk\*\* \([^)]*\bA\d+\b)/;

const cellsOf = (line) => line.split(/(?<!\\)\|/).slice(1, -1).map((cell) => cell.trim());
const lineAt = (text, offset) => text.slice(0, offset).split('\n').length;
const plain = (markdown) => markdown.replaceAll('**', '').replace(/\s+/g, ' ').trim();

/** The rulebook's rows: every table line whose first cell is a bare id under an `Id` header. */
export function rulebookRows(text) {
  const rows = [];
  let inTable = false;
  text.split('\n').forEach((line, index) => {
    if (!line.startsWith('|')) inTable = false;
    else if (line.startsWith('| Id | Owner statement |')) inTable = true;
    else if (inTable && !/^\|[-|\s]+\|$/.test(line)) {
      const cells = cellsOf(line);
      const [id, owner, mechanism, message, state = ''] = cells;
      const target = /\]\(([^)#\s]+)[^)]*\)/.exec(owner ?? '')?.[1];
      rows.push({
        id,
        line: index + 1,
        cells: cells.length,
        owner: target && path.posix.normalize(path.posix.join(path.posix.dirname(RULEBOOK), target)),
        mechanism,
        message,
        state: STATES.find((name) => state.startsWith(name)),
      });
    }
  });
  return rows;
}

/** The owner statements of `text`, in the three forms section 1 of the rulebook names. */
export function ownerStatements(text) {
  const forms = [
    { pattern: new RegExp(String.raw`\*\*(${ID})\. ([^]*?)\*\*`, 'gm'), sentence: (match) => match[2] },
    { pattern: new RegExp(String.raw`^### (${ID})\. (.*)$`, 'gm'), sentence: (match) => match[2] },
    { pattern: new RegExp(String.raw`^\| \*\*(${ID})\*\* \|.*$`, 'gm'), sentence: (match) => cellsOf(match[0])[1] },
  ];
  return forms
    .flatMap(({ pattern, sentence }) =>
      [...text.matchAll(pattern)].map((match) => ({ id: match[1], line: lineAt(text, match.index), sentence: plain(sentence(match)) })))
    .sort((a, b) => a.line - b.line);
}

/** Every statement of the package, with the file that makes it. */
function statementsOf(files) {
  return Object.entries(files)
    .filter(([file]) => file !== RULEBOOK)
    .flatMap(([file, text]) => ownerStatements(text).map((statement) => ({ ...statement, file })));
}

/** Section 5: a statement with no row, a row with no statement, and a statement made twice. */
export function packageProblems(files) {
  const rows = rulebookRows(files[RULEBOOK] ?? '');
  const statements = statementsOf(files);
  const problems = [];
  const seen = new Set();
  for (const row of rows) {
    const at = `${RULEBOOK}:${row.line}`;
    if (!new RegExp(`^${ID}$`).test(row.id) || row.cells !== 6 || !row.state) {
      problems.push(`${at}: \`${row.id}\` is not a row of six cells with an id and one of the states ${STATES.join(', ')}`);
      continue;
    }
    if (seen.has(row.id)) problems.push(`${at}: ${row.id} has two rows: a rule has one`);
    seen.add(row.id);
    if (!statements.some((statement) => statement.id === row.id && statement.file === row.owner)) {
      problems.push(`${at}: ${row.id} names no owner statement: ${row.owner ?? 'its owner cell has no link'} does not state it in bold (\`**${row.id}. sentence.**\`, \`### ${row.id}.\` or a table row whose first cell is \`**${row.id}**\`)`);
    }
  }
  const owners = new Map();
  const reference = 'if this only refers to the rule, take the bold off the id';
  for (const { id, file, line } of statements) {
    const at = `${file}:${line}`;
    if (!seen.has(id)) problems.push(`${at}: ${id} is stated here and has no row in ${RULEBOOK}: add one, or ${reference}`);
    if (owners.has(id)) problems.push(`${at}: ${id} is stated in ${owners.get(id)} too, and a rule has one owner: ${reference}; else keep one statement`);
    else owners.set(id, at);
  }
  return problems;
}

const AREA_OF_FORM = { I: 'invariant', C: 'concurrency', T: 'test', R: 'ratchet' };
const areaOf = (id) => /^R-([A-Z]+)-/.exec(id)?.[1] ?? AREA_OF_FORM[id[0]];

/** The rulebook's own figures, its count line and its table by area, against its rows. */
export function countProblems(text) {
  const rows = rulebookRows(text).filter((row) => row.state);
  const tally = (of) => STATES.map((state) => of.filter((row) => row.state === state).length);
  const problems = [];
  const holds = (line, what, written, counted) => {
    if (written !== counted) problems.push(`${RULEBOOK}:${line}: ${what} says ${written}, and the rows are ${counted}: correct it`);
  };
  const all = tally(rows);
  const line = /^\d+ rows: .*$/m.exec(text);
  const counted = `${rows.length} rows: ${STATES.map((state, at) => `${all[at]} ${state}`).join(', ')}`;
  if (line) holds(lineAt(text, line.index), 'the count line', line[0].trim(), counted);
  else problems.push(`${RULEBOOK}: has no count line: write \`${counted}\``);
  const areas = new Set(rows.map((row) => areaOf(row.id)));
  const table = /^\| Area \| enforced \|.*\n\|[-|\s]+\|\n((?:\|.*\n)+)/m.exec(text);
  const start = table ? lineAt(text, table.index) + 2 : 1;
  (table?.[1].trimEnd().split('\n') ?? []).forEach((written, index) => {
    const [area, ...figures] = cellsOf(written);
    const own = rows.filter((row) => areaOf(row.id) === area);
    areas.delete(area);
    holds(start + index, `the row of ${area}`, figures.join(' | '), [...tally(own), own.length].join(' | '));
  });
  for (const area of areas) problems.push(`${RULEBOOK}: the table by area has no row of ${area}: add one`);
  return problems;
}

const sectionOf = (text, number) => new RegExp(String.raw`^## ${number}\. [^]*?(?=^## |(?![^]))`, 'm').exec(text)?.[0] ?? '';

/** R-JOINT-1: each joint has a row with its status in section 2 and a full row in section 3. */
export function jointProblems(text) {
  const listed = [...sectionOf(text, 2).matchAll(/^\| (J\d+) \|.*$/gm)].map((match) => ({ id: match[1], status: cellsOf(match[0])[4] ?? '' }));
  const full = [...sectionOf(text, 3).matchAll(/^### (J\d+)\. /gm)].map((match) => match[1]);
  const says = (id, missing) => `[R-JOINT-1] a new joint has no row: add it to detail/joints.md with its status: ${id} ${missing}`;
  const problems = [
    ...listed.filter(({ id }) => !full.includes(id)).map(({ id }) => says(id, 'has no full row in section 3')),
    ...listed.filter(({ status }) => !JOINT_STATUS.test(status)).map(({ id }) => says(id, 'has no status in section 2 (shown, shown on <platforms>, or accepted risk with its id)')),
    ...full.filter((id) => !listed.some((joint) => joint.id === id)).map((id) => says(id, 'has no row in section 2')),
  ];
  return { count: listed.length, problems };
}

const COMMENT_BEFORE = /(?:^|\s)\/\/|^\s*\/?\*/;
/** What stands right before a text that is compared, searched for or listed, and never a message. */
const COMPARES = /(?:\b(?:starts_with|ends_with|strip_prefix|contains|split|startsWith|endsWith|includes|indexOf|toBe|toEqual|toContain|toMatch)\(|(?<!\breturn )\[)\s*$/;
const NAMED_TEXT = /\b(?:const|let|static)\s+(\w+)(?:\s*:[^=;]*)?\s*=\s*$/;

/** Whether the text of a constant goes into a message: into another text, or after a call's first argument. */
const isPrintedByName = (text, name) => new RegExp(String.raw`\{${name}\}|,\s*&?${name}\s*[,)]`).test(text);

/**
 * The rule ids `text` prints: a string a check fails with starts with its id in brackets. One in a
 * comment, one the code compares with or takes apart, and a constant no message takes are no print.
 */
export function printedIds(text) {
  return [...text.matchAll(new RegExp(String.raw`(["'\`])(?:\\n)*\[(${ID})\] `, 'g'))].filter((match) => {
    const before = text.slice(0, match.index);
    if (COMMENT_BEFORE.test(before.slice(before.lastIndexOf('\n') + 1)) || COMPARES.test(before)) return false;
    const end = text.indexOf(match[1], match.index + match[0].length);
    if (end !== -1 && /^\.\w/.test(text.slice(end + 1, end + 3))) return false;
    const name = NAMED_TEXT.exec(before.slice(-200))?.[1];
    return !name || isPrintedByName(text, name);
  }).map((match) => ({ id: match[2], line: lineAt(text, match.index) }));
}

/**
 * The ids beside a lint, which cannot print one itself: at the end of the lint's line in the
 * workspace manifest, or in the reason of a line of the app's clippy.toml. `off` says why a lint
 * holds nothing; `denies` is whether the lint command turns a warning into a failure.
 */
export function lintIds({ manifest, clippy, denies }) {
  const found = [];
  const levels = new Map();
  let table = '';
  manifest.split('\n').forEach((line, index) => {
    table = /^\[([^\]]+)\]/.exec(line)?.[1] ?? table;
    const lint = /^workspace\.lints\./.test(table) && /^([\w-]+) = (?:"(\w+)"|\{.*?\blevel = "(\w+)")/.exec(line);
    if (!lint) return;
    const [, name, bare, inTable] = lint;
    levels.set(name, bare ?? inTable);
    for (const [, id] of line.matchAll(new RegExp(String.raw`# \[(${ID})\]`, 'g'))) found.push({ id, lint: name, at: `${MANIFEST}:${index + 1}` });
  });
  let list = '';
  clippy.split('\n').forEach((line, index) => {
    list = /^([\w-]+) = \[/.exec(line)?.[1].replaceAll('-', '_') ?? list;
    const id = new RegExp(String.raw`^\s*\{.*\breason = "\[(${ID})\] `).exec(line)?.[1];
    if (id) found.push({ id, lint: list, at: `${CLIPPY}:${index + 1}` });
  });
  // Clippy warns on `disallowed_methods` and `disallowed_types` unless the manifest says otherwise.
  return found.map((lint) => {
    const level = levels.get(lint.lint) ?? 'warn';
    const holds = level === 'deny' || level === 'forbid' || (level === 'warn' && denies);
    return { ...lint, off: holds ? null : `the lint \`${lint.lint}\` is at level ${level}${level === 'warn' ? ' and the lint command does not deny warnings' : ''}` };
  });
}

/** The tests of an entry of `ID_NOT_PRINTED_YET` that no longer run, or `null` when it names none. */
function goneTests(waits, checks) {
  if (!waits.file || !waits.tests?.length) return null;
  const text = checks[waits.file] ?? '';
  return waits.tests.filter((name) => {
    const marks = new RegExp(String.raw`^((?:[ \t]*#\[[^\n]*\]\n)+)[ \t]*fn ${name}\(`, 'm').exec(text)?.[1] ?? '';
    return !/#\[test\]/.test(marks) || /#\[ignore\b/.test(marks);
  });
}

/**
 * R-CHECK-1's other half: each enforced rule is named by the check or the lint that holds it. A row
 * whose message is "that of X" is held by the check that prints X.
 */
export function enforcedRowProblems(rows, checks, lints, waiting = ID_NOT_PRINTED_YET) {
  const held = new Set([...Object.values(checks).flatMap((text) => printedIds(text).map(({ id }) => id)), ...lints.filter((lint) => !lint.off).map(({ id }) => id)]);
  const known = new Set(rows.map((row) => row.id));
  const printsFor = (row) => new RegExp(`^that of (${ID})\\b`).exec(row.message)?.[1] ?? row.id;
  return [
    ...lints.filter((lint) => lint.off).map((lint) => `[R-CHECK-1] ${lint.id} is named beside a lint that holds nothing: ${lint.off} (${lint.at})`),
    ...lints.filter((lint) => !known.has(lint.id)).map((lint) => `[R-CHECK-1] a lint names \`[${lint.id}]\`, which the rulebook does not hold: ${lint.at}`),
    ...rows
      .filter((row) => row.state === 'enforced' && !held.has(row.id) && !held.has(printsFor(row)) && !Object.hasOwn(waiting, row.id))
      .map((row) => `[R-CHECK-1] ${row.id} is enforced and no check prints its id: start the failure message of the check that holds it with \`[${printsFor(row)}] \`, or correct the row's state (${RULEBOOK}:${row.line})`),
    ...Object.keys(waiting)
      .filter((id) => held.has(id) || rows.find((row) => row.id === id)?.state !== 'enforced')
      .map((id) => `[R-CHECK-1] ${id} is in ID_NOT_PRINTED_YET and waits for nothing: remove its entry`),
    ...Object.entries(waiting).flatMap(([id, waits]) => {
      const gone = goneTests(waits, checks);
      if (gone?.length === 0) return [];
      return [`[R-CHECK-1] ${id} is in ID_NOT_PRINTED_YET and ${gone ? `its tests ${gone.join(', ')} no longer run in ${waits.file}` : 'names no file with the tests that hold it'}: name the tests that hold the rule today, or correct the row's state`];
    }),
  ];
}

/** R-TEST-14 as far as a script sees it: a check script that names a rule has a test beside it that names it too. */
export function unprovenScripts(checks) {
  return Object.entries(checks)
    .filter(([file]) => file.startsWith('scripts/') && !file.endsWith('.test.mjs'))
    .flatMap(([file, text]) =>
      [...new Set(printedIds(text).map(({ id }) => id))]
        .filter((id) => !(checks[file.replace(/\.mjs$/, '.test.mjs')] ?? '').includes(id))
        .map((id) => `[R-TEST-14] check \`${file}\` names ${id} and no test beside it does: give it an idle guard, and a planted case that fails`),
    );
}

/** R-CHECK-1: every id a check prints is in the rulebook. */
export function printedIdProblems(rows, checks) {
  const held = new Set(rows.map((row) => row.id));
  return Object.entries(checks).flatMap(([file, text]) =>
    printedIds(text)
      .filter(({ id }) => !held.has(id))
      .map(({ id, line }) => `[R-CHECK-1] check prints \`[${id}]\`, which the rulebook does not hold: ${file}:${line}. Give the rule its row; where the text is data and no message, keep the bracket and the id apart in it (\`['[', '${id}] '].join('')\`)`));
}

/** The other half of R-NAME-18, whose shape a Rust test holds: the budget a crate's `limits.rs` cites exists. */
export function citedBudgetProblems(budgets, checks) {
  const held = new Set([...budgets.matchAll(/^\| \*\*(Q\d+)\*\* \|/gm)].map((match) => match[1]));
  return Object.entries(checks)
    .filter(([file]) => /^src-tauri\/crates\/[^/]+\/src\/limits\.rs$/.test(file))
    .flatMap(([file, text]) =>
      [...text.matchAll(/; \/\/ (Q\d+)$/gm)]
        .filter((match) => !held.has(match[1]))
        .map((match) => `[R-NAME-18] ${file}:${lineAt(text, match.index)} cites ${match[1]}, which ${BUDGETS} does not hold: cite its budget, or say \`// not a budget: <reason>\``));
}

function readPackage(root) {
  const files = readdirSync(path.join(root, PACKAGE), { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.md'));
  return Object.fromEntries(files.sort().map((file) => [`${PACKAGE}/${file.split(path.sep).join('/')}`, readFileSync(path.join(root, PACKAGE, file), 'utf8')]));
}

/** Where a check can live: Rust, the scripts, the hooks and the page's tests. */
const CHECK_FILES = ['src-tauri/*.rs', 'scripts/*.mjs', '.githooks/*', 'tests/*.ts', 'src/*.test.ts', 'src/*.test.tsx'];

function readChecks(root) {
  const listed = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...CHECK_FILES], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 });
  return Object.fromEntries(
    listed.split('\0').filter(Boolean).flatMap((file) => {
      try {
        return [[file, readFileSync(path.join(root, file), 'utf8')]];
      } catch (error) {
        if (error.code === 'ENOENT') return []; // deleted, not committed yet
        throw error;
      }
    }),
  );
}

function readLints(root) {
  const read = (file) => readFileSync(path.join(root, file), 'utf8');
  return lintIds({ manifest: read(MANIFEST), clippy: read(CLIPPY), denies: / -- -D warnings\b/.test(RUST_LINT_COMMAND) });
}

export function check(files, checks, lints) {
  const rows = rulebookRows(files[RULEBOOK] ?? '');
  const joints = jointProblems(files[JOINTS] ?? '');
  const counts = { files: Object.keys(files).length, rows: rows.length, joints: joints.count, checkFiles: Object.keys(checks).length };
  const idle = Object.entries(AT_LEAST)
    .filter(([what, least]) => counts[what] < least)
    .map(([what, least]) => `[R-TEST-14] check \`architecture:check\` read only ${counts[what]} ${what}, at least ${least} are expected: the walk or a table's shape is broken`);
  return { counts, problems: [...idle, ...packageProblems(files), ...countProblems(files[RULEBOOK] ?? ''), ...joints.problems, ...printedIdProblems(rows, checks), ...enforcedRowProblems(rows, checks, lints), ...unprovenScripts(checks), ...citedBudgetProblems(files[BUDGETS] ?? '', checks)] };
}

/** What `--rule` prints: the sentence as its owner states it, where, and the row's state. */
export function ruleText(files, id) {
  const row = rulebookRows(files[RULEBOOK] ?? '').find((candidate) => candidate.id === id);
  const statement = statementsOf(files).find((candidate) => candidate.id === id && candidate.file === row?.owner);
  if (!row || !statement) return null;
  return `${id}. ${statement.sentence}\n${statement.file}:${statement.line} (${row.state}; row: ${RULEBOOK}:${row.line})`;
}

function main(args) {
  const files = readPackage(ROOT);
  if (args[0] === '--rule' && args.length === 2) {
    const text = ruleText(files, args[1]);
    if (!text) throw new Error(`${args[1]} has no row and owner statement in ${PACKAGE}`);
    console.log(text);
    return;
  }
  if (args.length > 0) throw new Error('usage: pnpm architecture:check [-- --rule <id>]');
  const { counts, problems } = check(files, readChecks(ROOT), readLints(ROOT));
  if (problems.length > 0) throw new Error(`${problems.length} problem(s):\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
  console.log(`[architecture:check] ok · ${counts.rows} rules in ${counts.files} files, ${counts.joints} joints, ids printed by ${counts.checkFiles} check files`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main(process.argv.slice(2).filter((arg) => arg !== '--'));
  } catch (error) {
    console.error(`[architecture:check] ${error.message}`);
    process.exit(1);
  }
}
