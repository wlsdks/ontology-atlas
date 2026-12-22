/** Shell commands run a few at a time under one time budget, from a caller that waits for all of them. */

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { spawnWithInput } from '../../spawn-with-input.mjs';

const SELF = fileURLToPath(import.meta.url);
const KEPT_CHARACTERS = 20_000;
/** A shell's own codes for a command it could not start, which judge no code. */
const NOT_STARTED = new Set([126, 127]);

/**
 * One `{ state, code, output }` per command, in order. `unfinished` is a command the budget or a
 * signal ended, or that never started; every process it started ends with it.
 */
export function runPool(commands, { cwd, env, budgetMs, jobs }) {
  const run = spawnWithInput(process.execPath, [SELF], {
    cwd, env, encoding: 'utf8', input: JSON.stringify({ commands, budgetMs, jobs }), maxBuffer: 64 * 1024 * 1024, timeout: Math.max(0, budgetMs) + 10_000,
  });
  if (run.status !== 0) throw new Error(`the commands could not be run (${run.error?.message ?? run.signal ?? `exit ${run.status}`})`);
  return JSON.parse(run.stdout);
}

async function main() {
  const { commands, budgetMs, jobs } = JSON.parse(readFileSync(0, 'utf8'));
  const deadline = Date.now() + budgetMs;
  const running = new Set();
  const end = (pid) => {
    try { process.kill(-pid, 'SIGKILL'); } catch { /* it ended by itself */ }
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(signal, () => {
      running.forEach(end);
      process.exit(130);
    });
  }
  const results = new Array(commands.length);
  const runOne = (index) => new Promise((resolve) => {
    const left = deadline - Date.now();
    let output = '';
    const settle = (state, code = null) => {
      results[index] = { state, code, output };
      resolve();
    };
    if (left <= 0) return settle('unfinished');
    const child = spawn(commands[index], { shell: true, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    if (child.pid) running.add(child.pid);
    const timer = setTimeout(() => end(child.pid), left);
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8').on('data', (chunk) => { output = (output + chunk).slice(-KEPT_CHARACTERS); });
    }
    child.on('error', () => settle('unfinished'));
    child.on('close', (code) => {
      clearTimeout(timer);
      running.delete(child.pid);
      settle(code === 0 ? 'passed' : code === null || NOT_STARTED.has(code) ? 'unfinished' : 'failed', code);
    });
  });
  let next = 0;
  await Promise.all(Array.from({ length: jobs }, async () => {
    while (next < commands.length) await runOne(next++);
  }));
  process.stdout.write(JSON.stringify(results));
}

if (process.argv[1] === SELF) await main();
