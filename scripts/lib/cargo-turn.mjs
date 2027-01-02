/**
 * `cargo` as a heavy step finds it: one Rust build at a time on this computer, and only while it builds.
 *
 * A turn that lasts until the tests end keeps everybody waiting who only wants to build. So `cargo test` and `cargo nextest run` are asked to build
 * alone first, in the turn, and then once more without it, when nothing is left to build.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { constants } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { compileTurn, IN_A_TURN } from './heavy-slots.mjs';

export const SHIM_FOLDER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'cargo-turn');

const BUILDS_NOTHING = new Set(['fmt', 'metadata', 'version', 'tree', 'pkgid', 'locate-project', 'fetch', 'search', 'help', 'deny', 'about', 'read-manifest']);
const ASKS = ['--version', '-V', '--help', '-h'];
/** What says how nextest runs its tests, and is refused or idle beside `--no-run`. */
const OF_THE_RUN = new Set(['--no-fail-fast', '--nff', '--fail-fast', '--ff', '--no-capture', '--nocapture', '--hide-progress-bar']);
const OF_THE_RUN_WITH_A_VALUE = new Set(['--test-threads', '-j', '--retries', '--max-fail', '--no-tests', '--status-level', '--final-status-level', '--failure-output', '--success-output', '--show-progress', '--stress-count', '--stress-duration', '--partition']);

function withoutRunOptions(args) {
  const kept = [];
  for (let at = 0; at < args.length; at += 1) {
    const name = args[at].split('=')[0];
    if (OF_THE_RUN.has(name)) continue;
    if (OF_THE_RUN_WITH_A_VALUE.has(name)) {
      if (!args[at].includes('=')) at += 1;
      continue;
    }
    kept.push(args[at]);
  }
  return kept;
}

/** What of a cargo call needs the turn, and what runs after it is given back; null for a part there is none of. */
export function phasesOf(args) {
  const split = args.indexOf('--');
  const own = split < 0 ? args : args.slice(0, split);
  const at = own.findIndex((arg) => !arg.startsWith('+'));
  const verb = own[at];
  if (verb === undefined || BUILDS_NOTHING.has(verb) || own.some((arg) => ASKS.includes(arg))) return { builds: null, runs: args };
  const isNextest = verb === 'nextest' && own[at + 1] === 'run';
  const runsTests = verb === 'test' || verb === 't' || isNextest;
  // Doc-tests compile as they run. Those of a call without `--doc` (`cargo test -p atlas-contract`) do so after the turn.
  if (!runsTests || own.includes('--no-run') || own.includes('--doc')) return { builds: args, runs: null };
  const builds = isNextest ? withoutRunOptions(own) : own;
  return { builds: [...builds, '--no-run'], runs: args };
}

/** The build folder of a call, which cargo puts beside the lock file of the workspace. */
export function targetOf(args, env, cwd = process.cwd()) {
  const valueOf = (name) => {
    const at = args.findIndex((arg) => arg === name || arg.startsWith(`${name}=`));
    if (at < 0) return undefined;
    return args[at].includes('=') ? args[at].slice(name.length + 1) : args[at + 1];
  };
  const asked = valueOf('--target-dir') ?? env.CARGO_TARGET_DIR;
  if (asked) return path.resolve(cwd, asked);
  const manifest = valueOf('--manifest-path');
  let found = manifest ? path.dirname(path.resolve(cwd, manifest)) : cwd;
  for (let folder = found; path.dirname(folder) !== folder; folder = path.dirname(folder)) {
    if (existsSync(path.join(folder, 'Cargo.lock'))) { found = folder; break; }
  }
  return path.join(found, 'target');
}

/**
 * What the tests start finds cargo itself: a test that waited for a turn would fail for being slow.
 *
 * A stop reaches the whole process group of a heavy step (`heavy-slots.mjs`), so cargo has it already. It
 * is not passed on: nextest takes a second one for impatience and kills the tests before they clean up.
 */
function runs(args, env) {
  const PATH = (env.PATH ?? '').split(path.delimiter).filter((folder) => path.resolve(folder || '.') !== SHIM_FOLDER).join(path.delimiter);
  return new Promise((resolve) => {
    const child = spawn('cargo', args, { stdio: 'inherit', env: { ...env, PATH } });
    const waitForIt = () => {};
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, waitForIt);
    child.on('error', () => resolve(127));
    child.on('exit', (code, signal) => {
      for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.off(name, waitForIt);
      resolve(code ?? 128 + (constants.signals[signal] ?? 0));
    });
  });
}

export async function cargoInTurn(args, env = process.env, { out = process.stderr, run = runs } = {}) {
  const { builds, runs: then } = env[IN_A_TURN] === '1' ? { builds: null, runs: args } : phasesOf(args);
  if (!builds) return run(then, env);
  const name = `cargo ${args.find((arg) => !arg.startsWith('+'))}`;
  const turn = await compileTurn({ env, out, name, target: targetOf(args, env) });
  try {
    const code = await run(builds, { ...env, [IN_A_TURN]: '1' });
    turn.built();
    return code !== 0 || !then ? code : await run(then, env);
  } finally {
    turn.release();
  }
}

if (import.meta.main) process.exitCode = await cargoInTurn(process.argv.slice(2));
