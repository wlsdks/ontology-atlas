/**
 * The command that builds the MCP program, shared by the build after a pull and the one before a
 * push: `pnpm mcp:build-binary`, waiting up to two hours for the machine-wide heavy-job lock where
 * `lockf` exists (macOS and the BSDs) so it never competes with another build for every core, and
 * at once elsewhere. A caller that already holds that lock, such as `lockf … git push` whose pre-push
 * hook builds, says so with `ATLAS_HEAVY_LOCK_HELD=1`: the build then runs at once, because waiting for
 * a lock its own ancestor holds never ends. `OATLAS_MCP_BUILD_COMMAND` replaces it, run through the
 * shell (a test stubs it).
 */
import { spawnSync } from 'node:child_process';

export const HEAVY_LOCK = '/tmp/atlas-heavy.lock';
const LOCK_WAIT_SECONDS = '7200';

function hasLockf() {
  return process.platform !== 'win32' && spawnSync('sh', ['-c', 'command -v lockf'], { stdio: 'ignore' }).status === 0;
}

/** @returns {{ command: string, args: string[], shell: boolean, locked: boolean }} */
export function buildCommand(env = process.env) {
  if (env.OATLAS_MCP_BUILD_COMMAND) return { command: env.OATLAS_MCP_BUILD_COMMAND, args: [], shell: true, locked: false };
  const pnpm = { command: 'pnpm', args: ['mcp:build-binary'], shell: process.platform === 'win32', locked: false };
  if (env.ATLAS_HEAVY_LOCK_HELD === '1' || !hasLockf()) return pnpm;
  return { command: 'lockf', args: ['-k', '-t', LOCK_WAIT_SECONDS, HEAVY_LOCK, pnpm.command, ...pnpm.args], shell: false, locked: true };
}
