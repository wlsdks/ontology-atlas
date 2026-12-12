/**
 * The command that builds the MCP program, shared by the build after a pull and the one before a
 * push: `pnpm mcp:build-binary` in one of the machine-wide heavy slots (`scripts/lib/heavy-slots.mjs`)
 * where `lockf` exists (macOS and the BSDs), so it takes turns with other builds, Rust and browser
 * runs instead of competing for every core, and at once elsewhere or under CI. A caller that already
 * holds a slot says so with `ATLAS_HEAVY_LOCK_HELD=1`: the build then runs at once, because waiting
 * for a slot its own ancestor holds never ends. `OATLAS_MCP_BUILD_COMMAND` replaces it, run through
 * the shell (a test stubs it).
 */
import { heavyArgs, leasePlan } from '../../lib/heavy-slots.mjs';

const BUILD = 'pnpm mcp:build-binary';

/** @returns {{ command: string, args: string[], shell: boolean, locked: boolean }} */
export function buildCommand(env = process.env, { lockf } = {}) {
  if (env.OATLAS_MCP_BUILD_COMMAND) return { command: env.OATLAS_MCP_BUILD_COMMAND, args: [], shell: true, locked: false };
  const pnpm = { command: 'pnpm', args: ['mcp:build-binary'], shell: process.platform === 'win32', locked: false };
  if (!leasePlan(env, lockf ? { lockf } : {}).lease) return pnpm;
  return { command: process.execPath, args: heavyArgs(BUILD, 'mcp:build-binary'), shell: false, locked: true };
}
