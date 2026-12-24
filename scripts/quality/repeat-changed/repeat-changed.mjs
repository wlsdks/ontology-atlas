#!/usr/bin/env node
/**
 * `pnpm tests:repeat-changed [--base=<ref>] [--shard=<i>/<n>] [--passes=<n>] [<file>...]`: runs each
 * Vitest and `node --test` file that `base..HEAD` adds or changes three times at once, without a
 * retry, and fails when any pass does, naming the test. A new file's tests run in mixed orders, the
 * same ones for the same commit. An edited file keeps the order written, and one more pass in a mixed
 * order only reports: a test there that leans on its neighbours may be older than this change. Named
 * files replace the change.
 *
 * Two limits keep it from holding up a landing: `MAX_FILES` per change and `LIMIT_SECONDS` per run.
 * What a limit, a browser spec or a measurement leaves out is named, in the job summary too, and
 * never counted as repeated. On a person's computer a run takes one of the machine-wide heavy slots
 * and its share of the cores, so many worktrees at once wait for each other; the seconds count from
 * the slot, not from the wait.
 */
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { assignShards } from '../../ci/vitest-shard-sequencer.mjs';
import { leasePlan, runHeavy } from '../../lib/heavy-slots.mjs';
import { cleanEnv, gitIn } from '../fail-first/old-worktree.mjs';
import { runnerOf } from '../fail-first/fix-plan.mjs';
import { changedTestFiles } from './choose.mjs';
import { orderOptions, runPasses } from './run-passes.mjs';
import { judgePasses } from './verdict.mjs';

const SELF = fileURLToPath(import.meta.url);
const PASSES = 3;
const MAX_FILES = 200;
const LIMIT_SECONDS = 120;
const USAGE = 'Usage: pnpm tests:repeat-changed [--base=<ref>] [--shard=<i>/<n>] [--passes=<n>] [<file>...]';

export function parseArgs(argv) {
  const options = { base: 'origin/main', shard: [1, 1], passes: PASSES, files: [] };
  for (const arg of argv) {
    const [name, value] = [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)];
    if (arg === '--') continue;
    if (name === '--base' && value) options.base = value;
    else if (name === '--shard' && /^[1-9]\d*\/[1-9]\d*$/.test(value)) options.shard = value.split('/').map(Number);
    else if (name === '--passes' && /^[1-9]\d*$/.test(value)) options.passes = Number(value);
    else if (arg.startsWith('-')) throw new Error(`unknown option ${arg}. ${USAGE}`);
    else options.files.push(arg);
  }
  if (options.shard[0] > options.shard[1]) throw new Error(`shard ${options.shard.join('/')} is out of range`);
  return options;
}

/** This shard's share of the files, balanced by measured seconds as the unit sweep is. */
export function shareOf(files, [index, count]) {
  if (count === 1) return files;
  const mine = new Set(assignShards(files.map((file) => ({ key: file.path, seconds: file.seconds })), count)[index - 1]);
  return files.filter((file) => mine.has(file.path));
}

function rerun(runner, file, seed) {
  const start = runner === 'vitest' ? ['pnpm exec vitest run'] : ['node --test'];
  return [...start, ...orderOptions(runner, seed), file].join(' ');
}

function failureLines(runner, { file, title, line, failed, passes, seed, why }) {
  const name = `${file || 'the run'}${line ? `:${line}` : ''}${title ? ` "${title}"` : ''}`;
  return [
    `FAILED ${failed} of ${passes} times${failed < passes ? ', so it is unsteady' : ''}: ${name}`,
    `  ${why}`,
    ...(file ? [`  to run it again: ${rerun(runner, file, seed)}`] : []),
  ];
}

/** An edited file's test that failed only in a mixed order: named, and never red. */
const orderLines = (runner, { file, title, why, seed }) => [
  `passes only in the order written, not refused: ${file || 'the run'}${title ? ` "${title}"` : ''}`,
  `  ${why}`,
  ...(file ? [`  to see it: ${rerun(runner, file, seed)}`] : []),
];

const annotation = ({ file, title, line, failed, passes, why }) =>
  `::error ${file ? `file=${file},` : ''}${line ? `line=${line},` : ''}title=A changed test failed ${failed} of ${passes} times::${`${title || file}: ${why}`.replace(/%/g, '%25').replace(/\r?\n/g, '%0A')}`;

function writeSummary(env, lines) {
  if (!env.GITHUB_STEP_SUMMARY || lines.length === 0) return;
  const body = ['', '#### Changed tests, repeated', '', ...lines.map((line) => `- ${line.replace(/[|`<>\r\n]/g, ' ').trim()}`), ''];
  try { appendFileSync(env.GITHUB_STEP_SUMMARY, `${body.join('\n')}\n`); } catch { /* A summary never decides the result. */ }
}

/** The files to repeat, those left out with why, and the seed of the first mixed order. */
function choose(options, { git, root, maxFiles }) {
  if (options.files.length > 0) {
    const files = options.files.map((file) => ({ path: file, runner: runnerOf(file), isNew: false, seconds: null }));
    const other = files.find((file) => file.runner !== 'vitest' && file.runner !== 'node');
    if (other) throw new Error(`${other.path} is no Vitest or \`node --test\` file. ${USAGE}`);
    return { files, leftOut: [] };
  }
  const { files, leftOut } = changedTestFiles({ git, root, base: git(['merge-base', options.base, 'HEAD']).trim() });
  const over = files.splice(maxFiles).map((file) => ({ path: file.path, why: `over the limit of ${maxFiles} files; it changed least` }));
  return { files, leftOut: [...leftOut, ...over] };
}

/** Runs the passes and prints what they say; gives the exit code. */
export async function repeatChanged(options, { root, env = process.env, say = (line) => console.log(line), limitSeconds = LIMIT_SECONDS, maxFiles = MAX_FILES } = {}) {
  const started = Date.now();
  const git = gitIn(root, cleanEnv(env));
  const { files, leftOut } = choose(options, { git, root, maxFiles });
  const mine = shareOf(files, options.shard);
  // One shard speaks for the whole change about what no shard runs.
  const omitted = options.shard[0] === 1 ? leftOut.map(({ path: file, why }) => `not repeated: ${file} (${why})`) : [];
  const failed = [];
  const reported = [];
  if (mine.length > 0) {
    say(`[repeat] ${mine.length} of ${files.length} changed test file(s), ${options.passes} times at once, no retry`);
    const firstSeed = Number.parseInt(git(['rev-parse', 'HEAD']).slice(0, 7), 16);
    const passes = Array.from({ length: options.passes }, (_, index) => firstSeed + index);
    // The passes together keep to the share of one step; CI sets no share and gives each every core.
    const workers = env.VITEST_MAX_WORKERS ? Math.max(1, Math.floor(Number(env.VITEST_MAX_WORKERS) / options.passes)) : null;
    const deadline = started + limitSeconds * 1000;
    for (const [runner, isNew] of [['vitest', true], ['vitest', false], ['node', true], ['node', false]]) {
      const group = mine.filter((file) => file.runner === runner && file.isNew === isNew).map((file) => file.path);
      if (group.length === 0) continue;
      const reportsOrder = !isNew && options.files.length === 0;
      const seeds = [...passes.map((seed) => (isNew ? seed : null)), ...(reportsOrder ? [firstSeed] : [])];
      const ran = await runPasses({ runner, files: group, seeds, workers, root, env, deadline });
      const { failures, unfinished } = judgePasses(group, ran.slice(0, options.passes));
      const refused = new Set(failures.map((failure) => failure.file));
      for (const failure of reportsOrder ? judgePasses(group, ran.slice(options.passes)).failures : []) {
        if (!refused.has(failure.file)) reported.push(...orderLines(runner, failure));
      }
      for (const failure of failures) {
        failed.push(...failureLines(runner, failure));
        if (env.GITHUB_ACTIONS === 'true') say(annotation(failure));
      }
      for (const { file, finished } of unfinished) omitted.push(`not repeated: ${file} (the ${limitSeconds} s were up; ${finished} of ${options.passes} passes finished)`);
    }
  }
  for (const line of [...omitted, ...reported, ...failed]) say(`[repeat] ${line}`);
  writeSummary(env, [...omitted, ...reported, ...failed]);
  // Named files are asked for as a proof, and a pass that never ended proves nothing.
  const red = failed.length > 0 || (options.files.length > 0 && omitted.length > 0);
  say(`[repeat] ${red ? 'failed' : mine.length > 0 ? 'every finished pass is green' : 'no changed test file for this run'}, ${((Date.now() - started) / 1000).toFixed(1)} s`);
  return red ? 1 : 0;
}

async function main(argv) {
  const options = parseArgs(argv);
  // The child holds the slot and its share of the cores; CI and a caller that holds one run here.
  if (leasePlan().lease) return runHeavy({ command: [process.execPath, SELF, ...argv].map((word) => `'${word.replaceAll("'", "'\\''")}'`).join(' '), name: 'tests:repeat-changed' });
  return repeatChanged(options, { root: path.resolve(path.dirname(SELF), '..', '..', '..') });
}

if (process.argv[1] && path.resolve(process.argv[1]) === SELF) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(`[repeat] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  }
}
