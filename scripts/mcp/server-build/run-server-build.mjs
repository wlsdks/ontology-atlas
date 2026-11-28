#!/usr/bin/env node
/**
 * The background half of `rebuild-after-pull.mjs`: runs the MCP program build with its output in a
 * log, and while it runs leaves the launcher's marker (`BUILD_MARKER` beside the program) so an agent
 * started meanwhile is told a build is under way rather than told to start one.
 *
 *   node scripts/mcp/server-build/run-server-build.mjs <checkout> <log file>
 *
 * The build waits up to two hours for the machine-wide heavy-job lock where `lockf` exists (macOS and
 * the BSDs), so it never competes with another build for every core; elsewhere it runs at once.
 * `OATLAS_MCP_BUILD_COMMAND` replaces `pnpm mcp:build-binary`, run through the shell.
 */
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { BUILD_MARKER } from '../../../mcp/src/index.js';

const HEAVY_LOCK = '/tmp/atlas-heavy.lock';
const LOCK_WAIT_SECONDS = '7200';

function hasLockf() {
  return process.platform !== 'win32' && spawnSync('sh', ['-c', 'command -v lockf'], { stdio: 'ignore' }).status === 0;
}

function buildCommand(env) {
  if (env.OATLAS_MCP_BUILD_COMMAND) return { command: env.OATLAS_MCP_BUILD_COMMAND, args: [], shell: true };
  const pnpm = { command: 'pnpm', args: ['mcp:build-binary'], shell: process.platform === 'win32' };
  if (!hasLockf()) return pnpm;
  return { command: 'lockf', args: ['-k', '-t', LOCK_WAIT_SECONDS, HEAVY_LOCK, pnpm.command, ...pnpm.args], shell: false };
}

const [checkout, log] = process.argv.slice(2);
const marker = path.join(checkout, 'src-tauri', 'binaries', BUILD_MARKER);
mkdirSync(path.dirname(marker), { recursive: true });
writeFileSync(marker, `${JSON.stringify({ pid: process.pid, log })}\n`);
const output = openSync(log, 'w');
const { command, args, shell } = buildCommand(process.env);
const build = spawn(command, args, { cwd: checkout, stdio: ['ignore', output, output], shell, windowsHide: true });
const finish = (code) => {
  rmSync(marker, { force: true });
  closeSync(output);
  process.exit(code);
};
build.on('error', (error) => {
  writeFileSync(log, `could not start the build: ${error.message}\n`, { flag: 'a' });
  finish(1);
});
build.on('exit', (code) => finish(code ?? 1));
