#!/usr/bin/env node
// Checks the design package in docs/architecture/ against its own rulebook: section 5 of
// detail/rulebook.md (each rule has one owner statement and one row), R-JOINT-1 of detail/joints.md,
// and R-CHECK-1 of detail/conventions.md: each id a check prints is in the rulebook, each rule the
// rulebook calls enforced or ratcheted is named by the check or the lint that holds it, and each rule
// it calls planned waits for a slice that migration.md does not call built. Beside them it compares
// the lists of src-tauri/shrinking-lists.toml that take no new line, and the files of an area crate over
// its size, with the merge base.
//
//   pnpm architecture:check
//   pnpm architecture:check -- --rule R-PERS-1     # the rule's sentence, from its owner file
//   pnpm architecture:check -- --list S16          # the rules that wait for a slice, or stand in a state (review)

import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { appSource, areaCrates, areaParts } from '../lib/area-crates.mjs';
import { RUST_LINT_COMMAND } from '../lib/check-rules/desktop.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PACKAGE = 'docs/architecture';
const RULEBOOK = `${PACKAGE}/detail/rulebook.md`;
const JOINTS = `${PACKAGE}/detail/joints.md`;
const BUDGETS = `${PACKAGE}/quality-and-budgets.md`;
const MIGRATION = `${PACKAGE}/migration.md`;
const LISTS = 'src-tauri/shrinking-lists.toml';

/** Fewer than these mean the walk or a table's shape broke, not that the package is clean. */
export const AT_LEAST = Object.freeze({ files: 25, rows: 250, joints: 16, slices: 37, checkFiles: 1_000 });

const MANIFEST = 'src-tauri/Cargo.toml';
const CLIPPY = 'src-tauri/clippy.toml';

const ID = String.raw`(?:R-[A-Z]+-\d+|[CIRT]\d+)`;
const STATES = ['enforced', 'ratcheted', 'planned', 'review', 'withdrawn'];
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
        stateCell: state,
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

const SLICE = /\b(?:S\d\d?[a-z]?|Refit-\d)\b/g;
const SLICE_STATES = ['built', 'built in part', 'not started', 'held', 'refused', 'dropped'];

/** The table of migration.md that says how each slice stands: its state, and for one built in part the rules it still owes. */
export function sliceStates(text) {
  const table = /^\| State \| Slices \| Rules still owed \|\n\|[-|\s]+\|\n((?:\|.*\n)+)/m.exec(text)?.[1] ?? '';
  return new Map(
    table.trimEnd().split('\n').filter(Boolean).flatMap((line) => {
      const [state, slices, owed] = cellsOf(line);
      const owes = Object.fromEntries(owed.split(';').map((part) => part.split(':')).map(([slice, ids = '']) => [slice.trim(), ids.split(',').map((id) => id.trim())]));
      return [...slices.matchAll(SLICE)].map(([slice]) => [slice, { state, owes: owes[slice] ?? [] }]);
    }),
  );
}

/** The slices, and whether an event, that the planned part of a row's state waits for; `null` where nothing is planned. */
function waitsFor(row) {
  const planned = (row.stateCell ?? '').split(';').map((clause) => /\bplanned\b.*/.exec(clause)?.[0]).filter(Boolean);
  if (planned.length === 0) return null;
  const text = planned.join(' ');
  return { slices: [...new Set([...text.matchAll(SLICE)].map(([slice]) => slice))], isAnEvent: /\bthe first\b/.test(text) };
}

/** Each rule that is planned waits for something that can still come, and each rule a slice owes is planned for it. */
export function plannedRowProblems(rows, slices) {
  const instead = 'name the check that holds it (enforced), the slice or the first event that will bring one, or say `review` or `withdrawn`';
  return [
    ...[...slices].filter(([, { state }]) => !SLICE_STATES.includes(state)).map(([slice, { state }]) => `${MIGRATION}: ${slice} has the state \`${state}\`, which is none of ${SLICE_STATES.join(', ')}`),
    ...rows.flatMap((row) => {
      const waits = waitsFor(row);
      if (!waits) return [];
      const at = `(${RULEBOOK}:${row.line})`;
      if (waits.slices.length === 0 && !waits.isAnEvent) return [`[R-CHECK-1] ${row.id} is planned and names no slice and no first event: ${instead} ${at}`];
      return waits.slices.flatMap((slice) => {
        const { state, owes } = slices.get(slice) ?? {};
        if (!state) return [`[R-CHECK-1] ${row.id} is planned for ${slice}, which has no state in ${MIGRATION}, section 2.1: add it there ${at}`];
        if (['built', 'refused', 'dropped'].includes(state)) return [`[R-CHECK-1] ${row.id} is planned for ${slice}, which is ${state} (${MIGRATION}, section 2.1): ${instead} ${at}`];
        if (state === 'built in part' && !owes.includes(row.id)) return [`[R-CHECK-1] ${row.id} is planned for ${slice}, which is built and does not owe it (${MIGRATION}, section 2.1): ${instead} ${at}`];
        return [];
      });
    }),
    ...[...slices].flatMap(([slice, { owes }]) =>
      owes
        .filter((id) => !waitsFor(rows.find((row) => row.id === id) ?? {})?.slices.includes(slice))
        .map((id) => `[R-CHECK-1] ${slice} is said to owe ${id}, whose row does not wait for it: take ${id} off the slice's line in ${MIGRATION}, section 2.1`)),
  ];
}

/** A rule no check holds says so in its mechanism, with the reason. */
export function reviewRowProblems(rows) {
  return rows
    .filter((row) => row.state === 'review' && !row.mechanism.startsWith('review: '))
    .map((row) => `[R-CHECK-1] ${row.id} is held by review and its mechanism does not say why: start that cell with \`review: <reason>\` (${RULEBOOK}:${row.line})`);
}

/** The names of each list of shrinking-lists.toml. */
export function namesByList(text) {
  const lists = {};
  let list = null;
  for (const line of text.split('\n')) {
    list = /^(\w+) = \[/.exec(line)?.[1] ?? list;
    const name = /^\s*"(.*)",?\s*$/.exec(line)?.[1];
    if (list && name) (lists[list] ??= []).push(name);
  }
  return lists;
}

/** Whether the command is the one kind that may still join: it takes a repository's turn (acts.md 4.1). */
function takesATurn(command, checks) {
  const ofTheApp = appSource(areaCrates(ROOT));
  return Object.entries(checks).some(([file, text]) => {
    if (!ofTheApp.test(file)) return false;
    const [, body] = text.split(new RegExp(String.raw`\bfn ${command}\b`));
    return body !== undefined && body.split('#[tauri::command')[0].includes('Turns::of_the_app()');
  });
}

const WINDOW_OR_APP = /\b(?:AppHandle|Webview|WebviewWindow|Window)\b/;

/** Whether the command's signature takes the window or the app, the one reason a shell command stands outside the catalogue. */
function takesTheWindow(command, checks) {
  const ofTheApp = appSource(areaCrates(ROOT));
  const signature = new RegExp(String.raw`\bfn ${command}\b([^{;]*)`);
  return Object.entries(checks).some(([file, text]) => ofTheApp.test(file) && WINDOW_OR_APP.test(signature.exec(text)?.[1] ?? ''));
}

/**
 * Lines that joined a list of what the app crate still holds from before the catalogue. The Rust test
 * asks for the line of whatever the code has, so a line typed by hand would satisfy it. `before` is
 * the file at the merge base, or `null` when there is none to compare with. One area crate gone and one
 * new is a crate renamed, and its edges are read under its new name. A part of an area (`parts`: what each was cut
 * from) is read as that area: an edge of it joins where the area had the same one, or inside the area.
 */
export function joinedLines(before, after, checks, parts = {}) {
  if (before === null) return [];
  const [was, now] = [namesByList(before), namesByList(after)];
  const joined = (list, had = was[list] ?? []) => (now[list] ?? []).filter((name) => !had.includes(name));
  const renamed = (had = [], has = []) => {
    const [gone, come] = [had.filter((name) => !has.includes(name)), has.filter((name) => !had.includes(name))];
    return gone.length === 1 && come.length === 1 ? { [gone[0]]: come[0] } : {};
  };
  const underNewNames = (edges = [], names) => edges.map((edge) => edge.split(' -> ').map((name) => names[name] ?? name).join(' -> '));
  const crates = (edges = []) => [...new Set(edges.flatMap((edge) => edge.split(' -> ')))];
  const areas = renamed(crates(was.area_edges), crates(now.area_edges).filter((name) => !(name in parts)));
  const whole = (edge) => edge.split(' -> ').map((name) => parts[name] ?? name);
  const hadWhole = new Set(underNewNames(was.area_edges, areas).map((edge) => whole(edge).join(' -> ')));
  const opensNothing = (edge) => edge.split(' -> ').some((name) => name in parts) && (whole(edge)[0] === whole(edge)[1] || hadWhole.has(whole(edge).join(' -> ')));
  const hadAreas = /^area_edges = \[/m.test(before);
  const refused = (id, list, name, instead) => `[${id}] \`${name}\` joined \`${list}\` of ${LISTS}, which takes no new line: ${instead}`;
  return [
    ...joined('commands')
      .filter((name) => !takesATurn(name, checks))
      .map((name) => refused('R1', 'commands', name, 'declare it as an operation, `pnpm operation:new`; only a command that takes a repository\'s turn joins, which `--kind=act --changes=repository` writes')),
    ...(/^shell_commands = \[/m.test(before) ? joined('shell_commands') : [])
      .filter((name) => !takesTheWindow(name, checks))
      .map((name) => refused('T16', 'shell_commands', name, 'its signature takes neither the window nor the app, so declare it as an operation, `pnpm operation:new`')),
    ...(hadAreas ? joined('area_edges', underNewNames(was.area_edges, areas)) : []).filter((edge) => !opensNothing(edge)).map((edge) => refused('R17', 'area_edges', edge, 'have the root pass it in, or put what both crates need in a crate below')),
  ];
}

/**
 * What a part of an area may not say or do, by the edges of shrinking-lists.toml: it names the area it
 * was cut from, never another part, and no part or area names one that stands on it.
 */
export function partProblems(parts, areas, after) {
  const refused = (what) => `[R17] ${what}`;
  const named = Object.entries(parts).flatMap(([part, of]) => {
    if (!areas.includes(of)) return [refused(`\`${part}\` states \`cut_from = "${of}"\`, which is no area crate: name the area it was cut from`)];
    return of in parts ? [refused(`\`${part}\` states \`cut_from = "${of}"\`, itself a part of \`${parts[of]}\`: name \`${parts[of]}\``)] : [];
  });
  const areaOf = (name) => parts[name] ?? name;
  const edges = (namesByList(after).area_edges ?? []).map((edge) => edge.split(' -> '));
  const circles = [...new Set(Object.values(parts))].flatMap((area) => {
    const inside = edges.filter((edge) => edge.every((name) => areaOf(name) === area));
    const standsOn = (upper, lower, seen = new Set()) =>
      inside.some(([from, to]) => from === upper && (to === lower || (!seen.has(to) && standsOn(to, lower, seen.add(to)))));
    const closing = inside.filter(([from, to]) => standsOn(to, from));
    const up = closing.filter(([from]) => from === area);
    return up.length > 0
      ? up.map(([, part]) => refused(`\`${area}\` names its part \`${part}\`, which stands on \`${area}\`: pass the value in from \`${part}\`, or put what both need in a part below`))
      : closing.slice(0, 1).map(([from, to]) => refused(`the parts \`${from}\` and \`${to}\` of \`${area}\` stand on each other: put what both need in a part below`));
  });
  return [...named, ...circles];
}

/** The lines an area crate may have, its tests included, and still take a new file (layers.md 4.4). */
export const LARGEST_CRATE = 30_000;

/**
 * A file that joined an area crate over that size. `before` is the paths of the Rust files at the merge base,
 * or `null` when there is none to compare with. A file under a new name joins nothing: as many went as came.
 */
export function overfullCrates(before, checks, areas) {
  if (before === null) return [];
  return areas.flatMap((crate) => {
    const inside = (file) => file.startsWith(`src-tauri/crates/${crate}/`) && file.endsWith('.rs');
    const now = Object.keys(checks).filter(inside);
    const lines = now.reduce((sum, file) => sum + checks[file].split('\n').length - 1, 0);
    const had = before.filter(inside);
    if (lines <= LARGEST_CRATE || now.length <= had.length) return [];
    const joined = now.filter((file) => !had.includes(file));
    return [`[T26] \`${crate}\` has ${lines} lines with its tests, over ${LARGEST_CRATE}, and takes no new file: ${joined.join(', ')}. Cut a part out of it (\`cut_from\`), or put the file in the crate below that keeps its kind`];
  });
}

/**
 * R-CHECK-1's other half: each enforced or ratcheted rule is named by the check or the lint that holds
 * it. A row whose message is "that of X" is held by the check that prints X.
 */
export function enforcedRowProblems(rows, checks, lints) {
  const held = new Set([...Object.values(checks).flatMap((text) => printedIds(text).map(({ id }) => id)), ...lints.filter((lint) => !lint.off).map(({ id }) => id)]);
  const known = new Set(rows.map((row) => row.id));
  const printsFor = (row) => new RegExp(`^that of (${ID})\\b`).exec(row.message)?.[1] ?? row.id;
  return [
    ...lints.filter((lint) => lint.off).map((lint) => `[R-CHECK-1] ${lint.id} is named beside a lint that holds nothing: ${lint.off} (${lint.at})`),
    ...lints.filter((lint) => !known.has(lint.id)).map((lint) => `[R-CHECK-1] a lint names \`[${lint.id}]\`, which the rulebook does not hold: ${lint.at}`),
    ...rows
      .filter((row) => ['enforced', 'ratcheted'].includes(row.state) && !held.has(row.id) && !held.has(printsFor(row)))
      .map((row) => `[R-CHECK-1] ${row.id} is ${row.state} and no check prints its id: start the failure message of the check that holds it with \`[${printsFor(row)}] \`, or correct the row's state (${RULEBOOK}:${row.line})`),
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

/** What git answers of the commit where this branch left the main one, or `null` when it knows no such place or no such file. */
function ofMergeBase(root, asked) {
  const git = (args) => {
    const { status, stdout } = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 });
    return status === 0 ? stdout : null;
  };
  const base = [process.env.DECISION_BASE_REF, 'origin/main', 'main'].filter(Boolean).map((ref) => git(['merge-base', 'HEAD', ref])?.trim()).find(Boolean);
  return base ? git(asked(base)) : null;
}

export function check(files, checks, lints, lists = { before: null, after: '' }, filesBefore = null) {
  const rows = rulebookRows(files[RULEBOOK] ?? '');
  const joints = jointProblems(files[JOINTS] ?? '');
  const counts = { files: Object.keys(files).length, rows: rows.length, joints: joints.count, slices: sliceStates(files[MIGRATION] ?? '').size, checkFiles: Object.keys(checks).length };
  const idle = Object.entries(AT_LEAST)
    .filter(([what, least]) => counts[what] < least)
    .map(([what, least]) => `[R-TEST-14] check \`architecture:check\` read only ${counts[what]} ${what}, at least ${least} are expected: the walk or a table's shape is broken`);
  return { counts, problems: [...idle, ...packageProblems(files), ...countProblems(files[RULEBOOK] ?? ''), ...joints.problems, ...printedIdProblems(rows, checks), ...enforcedRowProblems(rows, checks, lints), ...plannedRowProblems(rows, sliceStates(files[MIGRATION] ?? '')), ...reviewRowProblems(rows), ...joinedLines(lists.before, lists.after, checks, lists.parts), ...partProblems(lists.parts ?? {}, lists.areas ?? [], lists.after), ...overfullCrates(filesBefore, checks, lists.areas ?? []), ...unprovenScripts(checks), ...citedBudgetProblems(files[BUDGETS] ?? '', checks)] };
}

/** What `--rule` prints: the sentence as its owner states it, where, and the row's state. */
export function ruleText(files, id) {
  const row = rulebookRows(files[RULEBOOK] ?? '').find((candidate) => candidate.id === id);
  const statement = statementsOf(files).find((candidate) => candidate.id === id && candidate.file === row?.owner);
  if (!row || !statement) return null;
  return `${id}. ${statement.sentence}\n${statement.file}:${statement.line} (${row.state}; row: ${RULEBOOK}:${row.line})`;
}

/** What `--list` prints: the rows that wait for a slice, or stand in a state. */
export function listed(rows, wanted) {
  return rows.filter((row) => row.state === wanted || waitsFor(row)?.slices.includes(wanted)).map((row) => `${row.id}: ${row.state === 'review' ? row.mechanism : row.stateCell}`);
}

function main(args) {
  const files = readPackage(ROOT);
  if (args[0] === '--rule' && args.length === 2) {
    const text = ruleText(files, args[1]);
    if (!text) throw new Error(`${args[1]} has no row and owner statement in ${PACKAGE}`);
    console.log(text);
    return;
  }
  if (args[0] === '--list' && args.length === 2) {
    const found = listed(rulebookRows(files[RULEBOOK] ?? ''), args[1]);
    console.log(found.length > 0 ? found.join('\n') : `no rule waits for ${args[1]} or stands in that state`);
    return;
  }
  if (args.length > 0) throw new Error('usage: pnpm architecture:check [-- --rule <id> | --list <slice or state>]');
  const lists = { before: ofMergeBase(ROOT, (base) => ['show', `${base}:${LISTS}`]), after: readFileSync(path.join(ROOT, LISTS), 'utf8'), parts: areaParts(ROOT), areas: areaCrates(ROOT) };
  const filesBefore = ofMergeBase(ROOT, (base) => ['ls-tree', '-r', '--name-only', base, '--', 'src-tauri/crates'])?.split('\n') ?? null;
  const { counts, problems } = check(files, readChecks(ROOT), readLints(ROOT), lists, filesBefore);
  if (problems.length > 0) throw new Error(`${problems.length} problem(s):\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
  console.log(`[architecture:check] ok · ${counts.rows} rules in ${counts.files} files, ${counts.joints} joints, ids printed by ${counts.checkFiles} check files`);
}

if (import.meta.main) {
  try {
    main(process.argv.slice(2).filter((arg) => arg !== '--'));
  } catch (error) {
    console.error(`[architecture:check] ${error.message}`);
    process.exit(1);
  }
}
