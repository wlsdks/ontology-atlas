#!/usr/bin/env node
/**
 * The background half of `rebuild-after-pull.mjs`: runs the MCP program build with its output in a
 * log, and while it runs leaves the launcher's marker (`BUILD_MARKER` in `src-tauri/binaries/`) so an agent
 * started meanwhile is told a build is under way rather than told to start one.
 *
 *   node scripts/mcp/server-build/run-server-build.mjs <checkout> <log file>
 *
 * The command, and the heavy slot it waits for, is `buildCommand` (`build-command.mjs`).
 */
import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { BUILD_MARKER } from '../../../mcp/src/index.js';
import { buildCommand } from './build-command.mjs';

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
