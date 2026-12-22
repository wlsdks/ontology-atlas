/**
 * The one way this repository runs a child process that reads input while its caller waits
 * (`tests/contract/ci-gates/child-process-input.contract.test.ts`). `spawnSync`'s own `input` goes
 * through a Unix socket it ends with `shutdown` and keeps open until the child exits; macOS can
 * leave the child's `read` asleep through that, and then each waits for the other forever. A file
 * has an end the kernel answers at once, so the input is an unlinked temporary file instead.
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, openSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** Under the focused checks' five silent minutes, so the error names this child and not its step. */
const DEFAULT_TIMEOUT_MS = 120_000;
const SHOWN_COMMAND_LENGTH = 200;

function openInput(input) {
  const file = path.join(tmpdir(), `atlas-input-${randomUUID()}`);
  try {
    writeFileSync(file, input, { flag: 'wx', mode: 0o600 });
    return openSync(file, 'r');
  } finally {
    rmSync(file, { force: true });
  }
}

const neverEnded = (command, args, timeout, cause) =>
  new Error(`\`${[command, ...args].join(' ').slice(0, SHOWN_COMMAND_LENGTH)}\` did not end within ${timeout / 1000} s and was killed`, { cause });

/**
 * `spawnSync` with `input` (none is an empty input), stdout and stderr always piped. A child still
 * running after `timeout` is killed and the call throws, naming the command.
 * @param {string} command
 * @param {readonly string[]} args
 * @param {import('node:child_process').SpawnSyncOptions} [options]
 */
export function spawnWithInput(command, args, { input = '', timeout = DEFAULT_TIMEOUT_MS, ...options } = {}) {
  const inputFile = openInput(input);
  try {
    const result = spawnSync(command, args, {
      ...options, timeout, killSignal: 'SIGKILL', stdio: [inputFile, 'pipe', 'pipe'],
    });
    if (result.error?.code === 'ETIMEDOUT') {
      throw neverEnded(command, args, timeout, result.error);
    }
    return result;
  } finally {
    closeSync(inputFile);
  }
}

/**
 * The same without blocking its caller, so several children can run at once: the exit code and the
 * output as text, once the child has closed both.
 * @param {string} command
 * @param {readonly string[]} args
 * @param {import('node:child_process').SpawnOptions & { input?: string }} [options]
 * @returns {Promise<{ status: number | null, stdout: string, stderr: string }>}
 */
export function runWithInput(command, args, { input = '', timeout = DEFAULT_TIMEOUT_MS, ...options } = {}) {
  return new Promise((resolve, reject) => {
    const inputFile = openInput(input);
    const child = spawn(command, args, { ...options, stdio: [inputFile, 'pipe', 'pipe'] });
    closeSync(inputFile);
    const said = { stdout: '', stderr: '' };
    let late = false;
    // spawn's own `timeout` keeps its clock, and so the caller, running after a command that never started.
    const clock = setTimeout(() => { late = true; child.kill('SIGKILL'); }, timeout);
    for (const name of ['stdout', 'stderr']) child[name].setEncoding('utf8').on('data', (text) => { said[name] += text; });
    child.on('error', (error) => { clearTimeout(clock); reject(error); });
    child.on('close', (status) => {
      clearTimeout(clock);
      if (late) reject(neverEnded(command, args, timeout));
      else resolve({ status, ...said });
    });
  });
}
