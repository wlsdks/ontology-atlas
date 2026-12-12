#!/usr/bin/env node
/**
 * Called by the `pre-push` Git hook, after `wait-for-server-build.mjs`, when the branch changed the
 * MCP program or what asks it questions. A program older than its sources makes the launcher refuse
 * every check that starts it, and the push then failed on a check timing out (`docs:surface:check`)
 * with nothing naming the cause. So a missing or stale program is built here, by the same command
 * and under the same heavy-job lock as the build after a pull (`buildCommand`), and the push goes on
 * with a current one. A build that fails stops the push with one line naming `pnpm mcp:build-binary`
 * and its log. A build after a pull that is still running is left to finish, never raced.
 *
 *   node scripts/mcp/server-build/build-stale-server.mjs
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdtempSync, openSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { programPath, runningBuildLog, serverBuildInputs } from '../../../mcp/src/index.js';
import { buildCommand } from './build-command.mjs';
import { restoreProgram } from './program-cache.mjs';

/** 'current', 'stale', 'missing', or 'unsupported' (a platform Atlas builds no program for), as the launcher judges it. */
export function programState(checkout) {
  const program = programPath(checkout);
  if (program === null) return 'unsupported';
  if (!existsSync(program)) return 'missing';
  const inputs = serverBuildInputs(checkout);
  const newestMs = Math.max(0, ...inputs.map((file) => statSync(file).mtimeMs));
  return statSync(program).mtimeMs >= newestMs ? 'current' : 'stale';
}

/**
 * Builds the program when it is missing or stale, after placing this clone's verified build of the
 * same sources when there is one, before waiting for the heavy-job lock. Returns 'current',
 * 'building elsewhere', 'unsupported', 'restored', 'built' or 'failed'.
 */
export function buildStaleServer(checkout, { env = process.env, say = console.error, restore = restoreProgram } = {}) {
  const state = programState(checkout);
  if (state === 'current' || state === 'unsupported') return state;
  if (runningBuildLog(checkout) !== null) return 'building elsewhere';
  if (env.OATLAS_MCP_PROGRAM_STORE !== '0' && restore(checkout) === 'restored' && programState(checkout) === 'current') return 'restored';
  const { command, args, shell, locked } = buildCommand(env);
  const log = path.join(mkdtempSync(path.join(tmpdir(), 'atlas-mcp-build-')), 'build.log');
  say(
    `[pre-push] The MCP program is ${state === 'missing' ? 'not built' : 'older than its sources'}, so checks would be refused; ` +
      `building it${locked ? ' under the heavy-job lock' : ''} (pnpm mcp:build-binary, log: ${log}).`,
  );
  const output = openSync(log, 'w');
  const build = spawnSync(command, args, { cwd: checkout, env, stdio: ['ignore', output, output], shell, windowsHide: true });
  closeSync(output);
  if (build.status === 0 && programState(checkout) === 'current') return 'built';
  say(`[pre-push] Building the MCP program failed; run \`pnpm mcp:build-binary\` and push again (log: ${log}).`);
  return 'failed';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const checkout = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  process.exit(buildStaleServer(checkout) === 'failed' ? 1 : 0);
}
