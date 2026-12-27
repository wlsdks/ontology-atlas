/**
 * Starts the app and keeps what it says in files. Atlas on macOS points a socket among its standard
 * descriptors at /dev/null, and what Node calls a pipe is one.
 */
import { spawn } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** `stdout()` and `stderr()` read what was said until now, also once the app is gone. */
export function spawnHeard(program, args, options) {
  const folder = mkdtempSync(path.join(tmpdir(), 'atlas-said-'));
  process.once('exit', () => rmSync(folder, { recursive: true, force: true }));
  const files = ['stdout', 'stderr'].map((name) => path.join(folder, name));
  const open = files.map((file) => openSync(file, 'a'));
  try {
    const child = spawn(program, args, { ...options, stdio: ['ignore', ...open] });
    const [stdout, stderr] = files.map((file) => () => readFileSync(file, 'utf8'));
    return { child, stdout, stderr };
  } finally {
    open.forEach(closeSync);
  }
}
