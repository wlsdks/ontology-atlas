#!/usr/bin/env node
/**
 * Called by the `pre-push` Git hook before its checks. A merge or pull that changed the MCP
 * program's sources starts a background build (`rebuild-after-pull.mjs`); a push right after would
 * run checks that ask the program for an answer while it is still being built, and the launcher
 * refuses them. This waits for that build to end, at most ten minutes, and says so.
 *
 * It only waits and never builds. The background build already holds (or waits for) a
 * machine-wide heavy slot and the launcher's marker, so a second build started here could race it on the same output
 * file; waiting reuses the one builder. After the bound it gives up and lets the checks run, whose
 * launcher message ("being built after a pull") is then accurate.
 *
 *   node scripts/mcp/server-build/wait-for-server-build.mjs
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runningBuildLog } from '../../../mcp/src/index.js';

const WAIT_LIMIT_MS = 10 * 60 * 1000;
const POLL_MS = 1000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 'none' when no build was running, 'finished' when one ended within the limit, 'timed out' when
 * one was still running at the limit.
 */
export async function waitForServerBuild(
  checkout,
  { limitMs = WAIT_LIMIT_MS, pollMs = POLL_MS, wait = sleep, say = console.error } = {},
) {
  const log = runningBuildLog(checkout);
  if (log === null) return 'none';
  say(`[pre-push] The MCP server is being built after a pull; waiting for it to finish (up to ${Math.round(limitMs / 60000)} minutes${log ? `, log: ${log}` : ''}).`);
  for (let waited = 0; waited < limitMs; waited += pollMs) {
    await wait(pollMs);
    if (runningBuildLog(checkout) === null) return 'finished';
  }
  say('[pre-push] The MCP server build is still running; continuing, so checks that need the program may be refused.');
  return 'timed out';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const checkout = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  await waitForServerBuild(checkout);
}
