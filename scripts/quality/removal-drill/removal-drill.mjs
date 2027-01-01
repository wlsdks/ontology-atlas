#!/usr/bin/env node
/**
 * `pnpm removal:drill [base] [--json]`, `pnpm removal:drill -- --pick [--days=30]`: reads what the working tree took out
 * since `base` (default: where it left `origin/main`), puts each edited file back alone, and names the ones no check
 * notices. Had the removal missed such a place, nobody would know. `--pick` draws the feature to take out. Everything
 * runs in a temporary worktree, so the caller's files, index and branch stay untouched. It informs: the exit code is 1
 * only when the drill itself could not run.
 */
import { randomInt } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { cleanEnv, gitIn, openOldWorktree } from '../fail-first/old-worktree.mjs';
import { placeRustPrograms } from '../fail-first/rust-programs.mjs';
import { newFindings, placesOf, reportLines, summaryOf } from './places.mjs';

const USAGE = 'Usage: pnpm removal:drill [base] [--json] | --pick [--days=<n>]';
/** One place may have many tests over it; those still running then are told as not run. */
const TESTS_MS = 120_000;
const GENERATORS = ['scripts/docs-vault/build-docs-vault.mjs', 'scripts/i18n/build-messages.mjs'];

export function parseArgs(argv) {
  const options = { base: 'origin/main', json: false, pick: false, days: 30 };
  for (const arg of argv) {
    if (arg === '--') continue;
    if (arg === '--json') options.json = true;
    else if (arg === '--pick') options.pick = true;
    else if (/^--days=[1-9]\d*$/.test(arg)) options.days = Number(arg.slice(7));
    else if (arg.startsWith('-')) throw new Error(`unknown option ${arg}. ${USAGE}`);
    else options.base = arg;
  }
  return options;
}

/** The working tree as a commit no branch holds, by an index of its own. */
function snapshot(root, env, base) {
  const holder = mkdtempSync(path.join(tmpdir(), 'atlas-removal-index-'));
  try {
    const git = gitIn(root, { ...env, GIT_INDEX_FILE: path.join(holder, 'index'), GIT_AUTHOR_NAME: 'drill', GIT_AUTHOR_EMAIL: 'drill@example.invalid', GIT_COMMITTER_NAME: 'drill', GIT_COMMITTER_EMAIL: 'drill@example.invalid' });
    git(['read-tree', 'HEAD']);
    git(['add', '--all']);
    return git(['commit-tree', git(['write-tree']).trim(), '-p', base, '-m', 'removal']).trim();
  } finally {
    rmSync(holder, { recursive: true, force: true });
  }
}

const linesOf = (output, wanted) => output.split('\n').map((line) => line.trim()).filter((line) => wanted.test(line));

/**
 * What fails for `files` in the tree, each finding as one line. `without` gathers the checks that are not there: a place
 * only they would name comes out as silent, so the report says which.
 */
function checksIn(tree, files, without) {
  const at = (file) => path.join(tree.tree, file);
  const node = (script, args, options) => tree.run(process.execPath, [script, ...args], options);
  const program = async (name, script, args, wanted) => {
    if (!existsSync(at(script))) return without.add(name) && [];
    const { status, output } = await node(script, args);
    if (status === 0) return [];
    const said = linesOf(output, wanted);
    // A check that broke says nothing of the place, and must not pass for one that noticed it.
    if (said.length === 0) throw new Error(`${name} could not run: ${output.trim().split('\n').slice(-3).join(' | ')}`);
    return said.map((line) => `${name}: ${line}`);
  };
  const tests = async (name, args) => {
    if (!existsSync(at('node_modules/vitest/vitest.mjs'))) return without.add(name) && [];
    const results = path.join(tree.holder, `${name}.json`);
    rmSync(results, { force: true });
    const { timedOut } = await node('node_modules/vitest/vitest.mjs', [...args, '--maxWorkers=4', '--passWithNoTests', '--reporter=json', `--outputFile=${results}`], { deadline: Date.now() + TESTS_MS, extraEnv: { CI: '1' } });
    if (!existsSync(results)) return timedOut ? [] : [`${name}: did not start`];
    return JSON.parse(readFileSync(results, 'utf8')).testResults.flatMap(({ name: file, status, assertionResults }) => {
      const failed = assertionResults.filter((one) => one.status === 'failed').map((one) => one.fullName);
      const short = path.relative(tree.tree, file);
      return failed.length > 0 ? failed.map((title) => `${short}: ${title}`) : status === 'failed' ? [`${short}: does not load`] : [];
    });
  };
  const sources = files.filter((file) => /\.(?:tsx?|mjs|js)$/.test(file));
  return {
    quick: () => Promise.all([
      program('types', 'node_modules/@typescript/native/bin/tsc', ['-b'], /error TS/),
      program('dead code', 'scripts/quality/dead-code/check.mjs', [], /^\[dead-code\]/),
      sources.length === 0 ? [] : !existsSync(at('eslint.config.mjs')) ? without.add('lint') && [] : program('lint', 'node_modules/eslint/bin/eslint.js', ['--max-warnings', '0', '--no-warn-ignored', ...sources], /^\d+:\d+/),
      tests('words', ['run', 'tests/contract/messages']),
    ]).then((found) => new Set(found.flat())),
    slow: () => Promise.all([
      tests('contracts', ['run', 'tests/contract']),
      sources.length === 0 ? [] : tests('tests', ['related', '--run', ...sources]),
    ]).then((found) => new Set(found.flat())),
  };
}

export async function drill({ base = 'origin/main', cwd = process.cwd(), env = process.env, say = () => {}, onSignal } = {}) {
  const started = Date.now();
  const clean = cleanEnv(env);
  const root = gitIn(cwd, clean)(['rev-parse', '--show-toplevel']).trim();
  const git = gitIn(root, clean);
  const before = git(['merge-base', base, 'HEAD']).trim();
  const after = snapshot(root, clean, before);
  const rows = git(['diff', '--name-status', '--no-renames', '-z', before, after]).split('\0').slice(0, -1).reduce((all, text, index, cells) => (index % 2 === 0 ? [...all, { status: text, path: cells[index + 1] }] : all), []);
  const { own, places } = placesOf(rows, {
    hunksOf: (file) => (git(['diff', '-U0', '--no-renames', before, after, '--', file]).match(/^@@ /gm) ?? []).length,
    textOf: (side, file) => git(['show', `${side === 'before' ? before : after}:${file}`], { allowFail: true }),
  });
  if (own.length + places.length === 0) throw new Error(`nothing was taken out since ${before.slice(0, 10)}: remove the feature first, without committing if you like`);
  const report = { base: before, own, places, already: [], without: [], seconds: 0 };
  const isHeard = (place) => !place.isNew && !place.isComment && place.unheard === null;
  const heard = places.filter(isHeard);
  for (const place of places.filter((one) => !isHeard(one))) Object.assign(place, place.isNew ? { verdict: 'new', why: 'the removal wrote it' } : place.unheard ? { verdict: 'not judged', why: place.unheard } : { verdict: 'comment', why: 'only comments differ' });
  if (heard.length > 0) {
    const tree = openOldWorktree(root, clean, { onSignal });
    const without = new Set();
    try {
      const generate = async () => {
        for (const script of GENERATORS) if (existsSync(path.join(tree.tree, script))) await tree.run(process.execPath, [script]);
      };
      tree.git(['checkout', '--quiet', '--force', '--detach', after]);
      placeRustPrograms(root, tree.tree);
      await generate();
      say(`[removal-drill] the removal itself, then ${heard.length} places`);
      const bare = { quick: await checksIn(tree, [], without).quick(), slow: await checksIn(tree, heard.flatMap(({ files }) => files).filter((file) => existsSync(path.join(tree.tree, file))), without).slow() };
      report.already = [...bare.quick, ...bare.slow];
      for (const [index, place] of heard.entries()) {
        tree.git(['checkout', '--quiet', before, '--', ...place.files]);
        const hasWords = place.files.some((file) => file.includes('messages/'));
        if (hasWords) await generate();
        const checks = checksIn(tree, place.files, without);
        let found = newFindings(await checks.quick(), bare.quick);
        if (found.length === 0) found = newFindings(await checks.slow(), bare.slow);
        Object.assign(place, found.length > 0 ? { verdict: 'named', why: found[0] } : { verdict: 'silent', why: 'no check notices it' });
        say(`[removal-drill] ${index + 1}/${heard.length} ${place.verdict} ${place.name}`);
        tree.git(['checkout', '--quiet', after, '--', ...place.files]);
        if (hasWords) await generate();
      }
      report.without = [...without];
    } finally {
      tree.remove();
    }
  }
  report.seconds = Math.round((Date.now() - started) / 1000);
  return report;
}

/** One of the features merged in the last `days` that changed the app, by lot, so nobody chooses an easy one. */
export function pickFeature({ days, cwd = process.cwd(), env = process.env, draw = randomInt }) {
  const git = gitIn(cwd, cleanEnv(env));
  const features = git(['log', 'origin/main', '--no-merges', `--since=${days} days ago`, '--format=%h %s', '--', 'src']).split('\n').filter((line) => /^\w+ feat(?:\([^)]*\))?!?: /.test(line));
  if (features.length === 0) throw new Error(`no feature was merged in the last ${days} days`);
  return { of: features.length, feature: features[draw(features.length)] };
}

export async function main({ argv = process.argv.slice(2), cwd = process.cwd(), env = process.env, stdout = process.stdout, stderr = process.stderr } = {}) {
  try {
    const { base, json, pick, days } = parseArgs(argv);
    if (pick) {
      const { of, feature } = pickFeature({ days, cwd, env });
      stdout.write(`${feature}\n(drawn from ${of} feature commits of the last ${days} days)\n`);
      return 0;
    }
    const report = await drill({ base, cwd, env, say: (line) => stderr.write(`${line}\n`) });
    stdout.write(json ? `${JSON.stringify({ ...report, summary: summaryOf(report) }, null, 2)}\n` : `${reportLines(report).join('\n')}\n`);
    return 0;
  } catch (error) {
    stderr.write(`[removal-drill] ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

if (import.meta.main) process.exitCode = await main();
