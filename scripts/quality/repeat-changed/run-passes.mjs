import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const VITEST_REPORTER = fileURLToPath(new URL('../fail-first/vitest-reporter.mjs', import.meta.url));
const NODE_REPORTER = fileURLToPath(new URL('../fail-first/node-reporter.mjs', import.meta.url));

/** The options that run a file's tests in the order `seed` gives; with none, in the order written. */
export function orderOptions(runner, seed) {
  if (seed === null) return [];
  return runner === 'vitest' ? ['--sequence.shuffle.tests', `--sequence.seed=${seed}`] : ['--test-randomize', `--test-random-seed=${seed}`];
}

function passCommand({ runner, files, seed, workers, results }) {
  return runner === 'vitest'
    ? ['node_modules/vitest/vitest.mjs', 'run', '--includeTaskLocation', '--retry=0', ...(workers ? [`--maxWorkers=${workers}`] : []), ...orderOptions(runner, seed), `--reporter=${VITEST_REPORTER}`, ...files]
    : ['--test', ...(workers ? [`--test-concurrency=${workers}`] : []), ...orderOptions(runner, seed), `--test-reporter=${NODE_REPORTER}`, `--test-reporter-destination=${results}`, ...files];
}

/** The reporters' lines; a pass ended at the deadline can cut the last one. */
function readRows(file, root) {
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((line) => {
    try {
      const row = JSON.parse(line);
      return [{ ...row, file: path.relative(root, row.file).replaceAll(path.sep, '/') }];
    } catch {
      return [];
    }
  });
}

function endGroup(child) {
  try { process.kill(-child.pid, 'SIGKILL'); } catch { /* It just ended. */ }
}

function onePass({ runner, files, seed, index, passes, workers, root, env, deadline, directory, running }) {
  const results = path.join(directory, `${index}.ndjson`);
  writeFileSync(results, '');
  return new Promise((resolve) => {
    // A process group of its own, so the deadline also ends what a test started.
    const child = spawn(process.execPath, passCommand({ runner, files, seed, workers, results }), {
      cwd: root, env: { ...env, FAIL_FIRST_RESULTS: results, ATLAS_RUNS_AT_ONCE: String(passes * (Number(env.ATLAS_RUNS_AT_ONCE) || 1)) }, stdio: ['ignore', 'pipe', 'pipe'], detached: true,
    });
    running.add(child);
    let output = '';
    let timedOut = false;
    const keep = (chunk) => { output = `${output}${chunk}`.slice(-20_000); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const timer = setTimeout(() => {
      timedOut = true;
      endGroup(child);
    }, Math.max(0, deadline - Date.now()));
    const done = (status) => {
      clearTimeout(timer);
      running.delete(child);
      resolve({ runner, seed, status, timedOut, output, rows: readRows(results, root) });
    };
    child.on('error', (error) => { keep(error.message); done(1); });
    child.on('close', done);
  });
}

/**
 * Runs `files` once per entry of `seeds` (null for the order written), every pass at once: most of
 * our unsteady tests lost a race on a slow machine, and passes that share the cores slow each other.
 * The Vitest configuration stretches its hang limit by their number, so a whole-repository test that
 * only shares its cores is not called unsteady.
 * Gives one `{ seed, status, timedOut, output, rows }` per entry, `rows` as the fail-first reporters
 * write them. The results go to a folder of this run's own, so runs in many worktrees never meet.
 */
export async function runPasses({ runner, files, seeds, workers = null, root, env = process.env, deadline = Infinity }) {
  const directory = mkdtempSync(path.join(tmpdir(), 'atlas-repeat-'));
  const running = new Set();
  // A pass is outside this process's group, so Ctrl+C or a stopped session would leave it running.
  const stop = (signal) => {
    for (const child of running) endGroup(child);
    rmSync(directory, { recursive: true, force: true });
    process.exit(128 + constants.signals[signal]);
  };
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  for (const signal of signals) process.on(signal, stop);
  try {
    const clean = Object.fromEntries(Object.entries(env).filter(([key]) => !/^(?:VITEST|NODE_TEST_|NODE_V8_COVERAGE)/.test(key)));
    const limit = Number.isFinite(deadline) ? deadline : Date.now() + 2 ** 31 - 1;
    return await Promise.all(seeds.map((seed, index) => onePass({ runner, files, seed, index, passes: seeds.length, workers, root, env: clean, deadline: limit, directory, running })));
  } finally {
    for (const signal of signals) process.off(signal, stop);
    rmSync(directory, { recursive: true, force: true });
  }
}
