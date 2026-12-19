#!/usr/bin/env node
/**
 * `pnpm tests:fail-first [base] [--head=<ref>] [--limit=<seconds>] [--json]`: runs the tests each
 * `fix:` commit of `base..head` adds or changes against the code from before that fix, and names
 * the ones that pass there, since they would not have caught what the fix mends. It reads commits
 * only and runs in a temporary worktree, so the caller's files, index and branch stay untouched.
 * It informs: the exit code is 1 only when the check itself could not run.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { planFixes } from './fix-plan.mjs';
import { cleanEnv, gitIn, openOldWorktree } from './old-worktree.mjs';
import { placeRustPrograms } from './rust-programs.mjs';
import { caseVerdict } from './verdict.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORKERS = 4;
/**
 * Old code often leaves a new test waiting for something that never comes. That is an answer, so it
 * need not take the suite's 30 s each time; both runs get the same limit, so a test that is only
 * slow comes out as not judged. A `node --test` case may start programs and gets longer.
 */
const VITEST_CASE_MS = 10_000;
const NODE_CASE_MS = 120_000;
/** Ignored files the tests read, made from the tracked ones by the checkout's own scripts. */
const GENERATORS = ['scripts/docs-vault/build-docs-vault.mjs', 'scripts/i18n/build-messages.mjs'];
/** What those scripts read: while two revisions agree on it, the files one made serve the other. */
const GENERATED_FROM = ['docs', 'docs-i18n', 'samples', 'messages', 'package.json', 'scripts/docs-vault', 'scripts/i18n', 'scripts/lib'];
const USAGE = 'Usage: pnpm tests:fail-first [base] [--head=<ref>] [--limit=<seconds>] [--json]';

export function parseArgs(argv) {
  const options = { base: 'origin/main', head: 'HEAD', limit: null, json: false };
  for (const arg of argv) {
    if (arg === '--') continue;
    if (arg === '--json') options.json = true;
    else if (arg.startsWith('--head=')) options.head = arg.slice(7);
    else if (arg.startsWith('--limit=') && Number(arg.slice(8)) > 0) options.limit = Number(arg.slice(8));
    else if (arg.startsWith('-')) throw new Error(`unknown option ${arg}. ${USAGE}`);
    else options.base = arg;
  }
  return options;
}

/** The reporters' lines, with paths from the worktree's root; a run ended half-way can cut the last. */
function readRows(file, root) {
  return readFileSync(file, 'utf8').replaceAll(`${root}${path.sep}`, '').split('\n').filter(Boolean).flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });
}

/** Puts `revision` in the worktree; with `fix`, its test files as the fix left them on top. */
function place(root, tree, revision, fix) {
  tree.git(['checkout', '--quiet', '--force', '--detach', revision]);
  placeRustPrograms(root, tree.tree);
  if (!fix) return;
  const kept = fix.testSide.filter((file) => file.status !== 'D').map((file) => file.path);
  const gone = fix.testSide.filter((file) => file.status === 'D' || file.status === 'R').map((file) => file.from);
  if (gone.length) tree.git(['rm', '--quiet', '--force', '--ignore-unmatch', '--', ...gone]);
  if (kept.length) tree.git(['checkout', '--quiet', fix.sha, '--', ...kept]);
}

/**
 * Runs the changed tests in the worktree and gives `path -> { tests, errors }` for each file that
 * finished. Node's runner takes whole files; Vitest only the changed cases, since one the old code
 * leaves hanging would make every later case of its file wait too.
 */
async function runFiles(tree, files, deadline) {
  const results = path.join(tree.holder, 'results.ndjson');
  const finished = new Map();
  let timedOut = false;
  const revision = tree.git(['rev-parse', 'HEAD']).trim();
  if (!tree.generatedAt || tree.git(['diff', '--quiet', tree.generatedAt, revision, '--', ...GENERATED_FROM], { allowFail: true }) === null) {
    for (const script of GENERATORS) {
      if (existsSync(path.join(tree.tree, script))) ({ timedOut } = await tree.run(process.execPath, [script], { deadline }));
      if (timedOut) return { finished, timedOut, output: '' };
    }
    tree.generatedAt = revision;
  }
  let output = '';
  for (const runner of ['vitest', 'node']) {
    const chosen = files.filter((file) => file.runner === runner);
    const paths = chosen.map((file) => file.path);
    if (paths.length === 0) continue;
    writeFileSync(results, '');
    const args = runner === 'vitest'
      ? ['node_modules/vitest/vitest.mjs', 'run', '--includeTaskLocation', `--maxWorkers=${WORKERS}`, `--testTimeout=${VITEST_CASE_MS}`, `--testNamePattern=${chosen.flatMap((file) => file.cases.map((test) => test.pattern)).join('|')}`, `--reporter=${path.join(HERE, 'vitest-reporter.mjs')}`, ...paths]
      : ['--test', `--test-concurrency=${WORKERS}`, `--test-timeout=${NODE_CASE_MS}`, `--test-reporter=${path.join(HERE, 'node-reporter.mjs')}`, `--test-reporter-destination=${results}`, ...paths];
    // `CI` keeps the contract project's setup from compiling the MCP program for this copy.
    const ran = await tree.run(process.execPath, args, { deadline, extraEnv: { CI: '1', FAIL_FIRST_RESULTS: results } });
    output += ran.output;
    timedOut ||= ran.timedOut;
    const rows = readRows(results, tree.tree);
    for (const row of rows.filter((entry) => entry.end)) {
      finished.set(row.file, { errors: row.errors, tests: rows.filter((entry) => !entry.end && entry.file === row.file) });
    }
  }
  return { finished, timedOut, output };
}

const NOT_STARTED = Object.freeze({ finished: new Map(), timedOut: true, output: '' });

async function judgeFix(root, tree, fix, deadline) {
  const runAt = (revision, kept, files) => {
    if (Date.now() >= deadline) return NOT_STARTED;
    place(root, tree, revision, kept);
    return runFiles(tree, files, deadline);
  };
  const before = await runAt(fix.parent, fix, fix.tests);
  const rows = fix.tests.flatMap((file) => file.cases.map((test) => ({
    commit: fix.sha.slice(0, 10), subject: fix.subject, path: file.path, runner: file.runner, ...test, ...judge(before, file.path, test),
  })));
  // A failure is evidence only if the same test passes here with the fix in place.
  const failing = new Set(rows.filter((row) => row.verdict === 'fails').map((row) => row.path));
  if (failing.size === 0) return rows;
  const after = await runAt(fix.sha, null, fix.tests.filter((file) => failing.has(file.path)));
  return rows.map((row) => {
    if (row.verdict !== 'fails') return row;
    const now = judge(after, row.path, row);
    if (now.verdict === 'passes') return row;
    return { ...row, ...(now.verdict === 'left-out' ? now : { verdict: 'unjudged', why: `it fails here with the fix in place too: ${now.why}` }) };
  });
}

function judge(run, file, test) {
  const ran = run.finished.get(file);
  if (!ran && run.timedOut) return { verdict: 'left-out', why: '' };
  return caseVerdict(test, ran ?? { tests: [], errors: [{ message: run.output.trim().split('\n').at(-1) ?? '' }] });
}

export async function failFirst({ base = 'origin/main', head = 'HEAD', limit = null, cwd = process.cwd(), env = process.env, say = () => {}, onSignal } = {}) {
  const started = Date.now();
  const deadline = limit ? started + limit * 1000 : Infinity;
  const clean = cleanEnv(env);
  const root = gitIn(cwd, clean)(['rev-parse', '--show-toplevel']).trim();
  const git = gitIn(root, clean);
  const mergeBase = git(['merge-base', base, head]).trim();
  const fixes = planFixes({ git, root, base: mergeBase, head });
  const report = { base, head, fixes: fixes.length, tests: [], testOnly: [], notChecked: [], seconds: 0 };
  for (const fix of fixes) {
    const commit = fix.sha.slice(0, 10);
    if (!fix.testOnly) report.notChecked.push(...fix.notChecked.map((entry) => ({ commit, parent: fix.parent.slice(0, 10), ...entry })));
    else if (fix.tests.length || fix.notChecked.length) report.testOnly.push({ commit, subject: fix.subject });
  }
  const runnable = fixes.filter((fix) => !fix.testOnly && fix.tests.length > 0);
  if (runnable.length > 0) {
    const tree = openOldWorktree(root, clean, { onSignal });
    try {
      for (const [index, fix] of runnable.entries()) {
        say(`[fail-first] ${index + 1}/${runnable.length} ${fix.sha.slice(0, 10)} ${fix.subject}`);
        report.tests.push(...await judgeFix(root, tree, fix, deadline));
      }
    } finally {
      tree.remove();
    }
  }
  report.seconds = Math.round((Date.now() - started) / 100) / 10;
  return report;
}

const where = (row) => `${row.path}:${row.line} "${row.title}" (${row.commit})`;

/** The rows that share a commit and, with `byFile`, a file: `[first row, rows]` in their order. */
function grouped(rows, byFile) {
  const groups = new Map();
  for (const row of rows) {
    const key = byFile ? `${row.commit} ${row.path}` : row.commit;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.values()].map((group) => [group[0], group]);
}

/**
 * One line per finding, the fixes nothing shows first; `[]` when no fix in the range has anything
 * to say. A test that only changed and still holds is named just when its fix has no better one:
 * a fix that changes a signature edits the tests of the behaviour it keeps.
 */
export function findingLines(report) {
  const of = (verdict, rows = report.tests) => rows.filter((row) => row.verdict === verdict);
  const holds = (row) => `holds without the fix too, so it does not show the fix: ${where(row)}`;
  const unshown = [];
  const companions = [];
  for (const [{ commit, subject }, rows] of grouped(report.tests, false)) {
    const held = of('passes', rows);
    if (held.length === 0) continue;
    if (of('fails', rows).length > 0) {
      companions.push(...held.filter((row) => row.isNew).map(holds));
      continue;
    }
    const others = [
      [of('unloadable', rows).length, 'cannot load there'],
      [of('unjudged', rows).length + of('left-out', rows).length, 'not judged'],
      [report.notChecked.filter((row) => row.commit === commit).length, 'Rust or Playwright file(s) not checked'],
    ].filter(([count]) => count > 0).map(([count, what]) => `${count} ${what}`);
    unshown.push(`no test that ran fails without this fix: ${commit} ${subject}${others.length ? ` (${others.join(', ')})` : ''}`, ...held.map(holds));
  }
  return [
    ...unshown,
    ...companions,
    ...grouped(of('unloadable'), true).map(([row, rows]) => `asks for what the old code lacks, so it shows nothing yet: ${row.path}, ${rows.length} test(s) (${row.commit}): ${row.why}`),
    ...grouped(of('unjudged'), true).map(([row, rows]) => `could not be judged: ${row.path}, ${rows.length} test(s) (${row.commit}): ${row.why}`),
    ...grouped(of('left-out'), true).map(([row, rows]) => `left out, the time was up: ${row.path}, ${rows.length} test(s) (${row.commit})`),
    ...report.notChecked.map((row) => `not checked (${row.kind}): ${row.path} (${row.commit}); with the code of ${row.parent} back in place, run: ${row.command}`),
    ...report.testOnly.map((row) => `changes tests only, so there is no old code to run them on: ${row.commit} ${row.subject}`),
  ];
}

export function summaryLine(report) {
  if (report.fixes === 0) return `${report.base}..${report.head} has no \`fix:\` commit, so there is nothing to run`;
  const count = (verdict) => report.tests.filter((row) => row.verdict === verdict).length;
  return `${report.fixes} fix commit(s), ${report.tests.length} new or changed test(s): ${count('fails')} fail without their fix, ${count('passes')} hold without it, ${count('unloadable')} ask for what the old code lacks, ${count('unjudged') + count('left-out')} not judged, in ${report.seconds} s`;
}

export async function main({ argv = process.argv.slice(2), cwd = process.cwd(), env = process.env, stdout = process.stdout, stderr = process.stderr } = {}) {
  try {
    const options = parseArgs(argv);
    const report = await failFirst({ ...options, cwd, env, say: (line) => stderr.write(`${line}\n`) });
    stdout.write(options.json ? `${JSON.stringify(report, null, 2)}\n` : `${[summaryLine(report), ...findingLines(report)].join('\n')}\n`);
    return 0;
  } catch (error) {
    stderr.write(`[fail-first] ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
