#!/usr/bin/env node
/**
 * Called by the `post-merge` and `post-checkout` Git hooks. When the pull, merge or branch switch
 * changed a file the MCP program is built from, it starts `pnpm mcp:build-binary` in the background
 * and prints one line naming the log, so an agent's Atlas tools come back without anyone remembering
 * to build. It never waits for the build and never fails the Git command. The build runs in a
 * detached child, `scripts/mcp/server-build/run-server-build.mjs`, that writes the log.
 *
 *   node scripts/mcp/server-build/rebuild-after-pull.mjs merge
 *   node scripts/mcp/server-build/rebuild-after-pull.mjs checkout <previous HEAD> <new HEAD> <branch flag>
 *
 * The build inputs are the launcher's own (`serverBuildInputs`), so the hook builds exactly when the
 * launcher would refuse a stale program. Before building, it places this clone's verified build of
 * the same sources when there is one (`program-cache.mjs`), which takes well under a second. A
 * checkout that makes a new worktree (previous HEAD all zeros) only does that and builds nothing:
 * agents make worktrees by the dozen.
 * `OATLAS_MCP_AUTO_BUILD=0` turns it off; `OATLAS_MCP_BUILD_COMMAND` replaces the build command (a
 * test stubs it).
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { isServerBuildInput } from '../../../mcp/src/index.js';
import { restoreProgram } from './program-cache.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const NO_COMMIT = /^0+$/;

function git(checkout, args) {
  return execFileSync('git', args, { cwd: checkout, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

/** The paths the Git operation changed, or an empty list when it changed no commit. */
function changedPaths(checkout, [operation, previous, next, branchFlag]) {
  if (operation === 'merge') return git(checkout, ['diff', '--name-only', 'ORIG_HEAD', 'HEAD']).split('\n').filter(Boolean);
  if (operation !== 'checkout' || branchFlag !== '1' || !previous || !next || NO_COMMIT.test(previous) || previous === next) return [];
  return git(checkout, ['diff', '--name-only', previous, next]).split('\n').filter(Boolean);
}

/** Whether this checkout is a worktree being made: `checkout` from the all-zero commit. */
function makesWorktree([operation, previous]) {
  return operation === 'checkout' && typeof previous === 'string' && NO_COMMIT.test(previous);
}

/** 'restored', the started build's log, or null when nothing needed building or none was started. */
export function rebuildAfterPull(checkout, argv, env = process.env, { restore = restoreProgram } = {}) {
  if (env.OATLAS_MCP_AUTO_BUILD === '0') return null;
  const usesStore = env.OATLAS_MCP_PROGRAM_STORE !== '0';
  if (makesWorktree(argv)) return usesStore && restore(checkout) === 'restored' ? 'restored' : null;
  if (!changedPaths(checkout, argv).some((relative) => isServerBuildInput(checkout, relative))) return null;
  if (usesStore && restore(checkout) === 'restored') return 'restored';
  const logFolder = path.resolve(checkout, git(checkout, ['rev-parse', '--git-dir']).trim());
  mkdirSync(logFolder, { recursive: true });
  const log = path.join(logFolder, 'mcp-server-build.log');
  const child = spawn(process.execPath, [path.join(here, 'run-server-build.mjs'), checkout, log], {
    cwd: checkout,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env,
  });
  child.unref();
  return log;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const checkout = git(process.cwd(), ['rev-parse', '--show-toplevel']).trim();
    const log = rebuildAfterPull(checkout, process.argv.slice(2));
    if (log === 'restored') console.error("[mcp] Placed this clone's verified MCP program for these sources.");
    else if (log) console.error(`[mcp] The MCP server's sources changed; building it in the background (log: ${log}).`);
  } catch (error) {
    console.error(`[mcp] Could not start the MCP server build after this Git command: ${error.message}`);
  }
}
