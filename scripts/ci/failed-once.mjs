#!/usr/bin/env node
/**
 * Runs one Vitest sweep of main, and the test files that failed in it once more in a new process:
 *
 *   node scripts/ci/failed-once.mjs <vitest command>
 *
 * A red main holds every merge, and of 142 failed tests in 449 failed runs 42 passed on the same commit
 * later (up to 24 December 2026). Vitest's own `--retry` stays in the process whose modules are loaded
 * already, so a fault of the first use passed there. A sweep that failed otherwise (an error outside a
 * test, no list, more files than `MOST_FILES`) is not tried again. A file that passes the second time is
 * named on the run, because nobody opens a green one to look for it.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** More failed files than this are one broken thing, not several unsteady tests. */
const MOST_FILES = 5;

/** The second run of the failed files, or null when the sweep failed in a way another run cannot settle. */
export function secondRun(list) {
  const failed = list === null ? null : JSON.parse(list);
  if (!failed || failed.otherErrors > 0 || failed.files.length === 0 || failed.files.length > MOST_FILES) return null;
  const once = (values) => [...new Set(values)].sort();
  const files = once(failed.files.map(({ file }) => file));
  return { files, arguments: ['exec', 'vitest', 'run', ...files, ...once(failed.files.map(({ project }) => project)).map((project) => `--project=${project}`)] };
}

const readList = (file) => {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
};

export function runTwice([program, ...rest], { run = spawnSync, read = readList, log = console.log, env = process.env } = {}) {
  const folder = mkdtempSync(path.join(tmpdir(), 'atlas-failed-once-'));
  const list = path.join(folder, 'failed.json');
  try {
    const { status } = run(program, rest, { stdio: 'inherit', env: { ...env, VITEST_FAILED_FILE: list } });
    if (status === 0) return 0;
    const again = secondRun(read(list));
    if (!again) return status ?? 1;
    log(`[failed-once] ${again.files.length} failed; each runs once more in a new process: ${again.files.join(' ')}`);
    if (run('pnpm', again.arguments, { stdio: 'inherit', env }).status !== 0) return status ?? 1;
    for (const file of again.files) log(`::warning title=A test failed, then passed::${file}`);
    return 0;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

if (import.meta.main) process.exitCode = runTwice(process.argv.slice(2));
