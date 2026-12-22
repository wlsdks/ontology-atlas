#!/usr/bin/env node
// Checks the design package in docs/architecture/ against its own rulebook: section 5 of
// detail/rulebook.md (each rule has one owner statement and one row), R-JOINT-1 of detail/joints.md,
// and R-CHECK-1 of detail/conventions.md (the ids the checks print and the ids the rulebook holds).
//
//   pnpm architecture:check
//   pnpm architecture:check -- --rule R-PERS-1     # the rule's sentence, from its owner file

import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PACKAGE = 'docs/architecture';
const RULEBOOK = `${PACKAGE}/detail/rulebook.md`;
const JOINTS = `${PACKAGE}/detail/joints.md`;

/** Fewer than these mean the walk or a table's shape broke, not that the package is clean. */
export const AT_LEAST = Object.freeze({ files: 25, rows: 250, joints: 16, checkFiles: 1_000 });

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
  for (const { id, file, line } of statements) {
    const at = `${file}:${line}`;
    if (!seen.has(id)) problems.push(`${at}: ${id} is stated here and has no row in ${RULEBOOK}: add one`);
    if (owners.has(id)) problems.push(`${at}: ${id} is stated in ${owners.get(id)} too: a rule has one owner`);
    else owners.set(id, at);
  }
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

/** The rule ids `text` prints: a string a check fails with starts with its id in brackets. */
export function printedIds(text) {
  return [...text.matchAll(new RegExp(String.raw`["'\`]\[(${ID})\] `, 'g'))].map((match) => ({ id: match[1], line: lineAt(text, match.index) }));
}

/** R-CHECK-1: every id a check prints is in the rulebook. */
export function printedIdProblems(rows, checks) {
  const held = new Set(rows.map((row) => row.id));
  return Object.entries(checks).flatMap(([file, text]) =>
    printedIds(text)
      .filter(({ id }) => !held.has(id))
      .map(({ id, line }) => `[R-CHECK-1] check prints \`[${id}]\`, which the rulebook does not hold: ${file}:${line}`));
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

export function check(files, checks) {
  const rows = rulebookRows(files[RULEBOOK] ?? '');
  const joints = jointProblems(files[JOINTS] ?? '');
  const counts = { files: Object.keys(files).length, rows: rows.length, joints: joints.count, checkFiles: Object.keys(checks).length };
  const idle = Object.entries(AT_LEAST)
    .filter(([what, least]) => counts[what] < least)
    .map(([what, least]) => `only ${counts[what]} ${what} were read, at least ${least} are expected: the walk or a table's shape is broken`);
  return { counts, problems: [...idle, ...packageProblems(files), ...joints.problems, ...printedIdProblems(rows, checks)] };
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
  const { counts, problems } = check(files, readChecks(ROOT));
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
