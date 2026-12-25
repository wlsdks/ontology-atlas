// What the app costs while nobody looks (docs/specs/2026-12-25-atlas-at-rest.md): it is started with
// no window, left alone, and read from outside, its helpers and ended children with it.
import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { childrenOf, webkitHelpers } from './macos-memory.mjs';

/** Starts the app with no window (`src-tauri/src/app_shell/webview_verify.rs`). */
export const AT_REST_ENV = 'ONTOLOGY_ATLAS_VERIFY_AT_REST';
const MB = 1048576;
const SAMPLE_MS = 5000;
const CARGO_ROOT = fileURLToPath(new URL('../../../src-tauri', import.meta.url));

/**
 * Starts the app as Finder does and gives it as `{ pid, exitCode, kill }`. One started from a terminal
 * is the terminal's to macOS, and its WebKit processes with it, so none could be told to be the app's.
 * `open` hands on the variables it was given, so it is given none of this shell's.
 */
export async function openApp({ bundle, executable, env }) {
  const running = () => (spawnSync('/usr/bin/pgrep', ['-f', `^${executable}`], { encoding: 'utf8' }).stdout ?? '').split('\n').filter(Boolean).map(Number);
  const [already] = running();
  // A second copy hands over to the first and ends.
  if (already) throw new Error(`the measured app runs already, as process ${already}; end it first`);
  const opened = spawnSync('/usr/bin/open', ['-n', '-g', '-j', ...Object.entries(env).flatMap(([name, value]) => ['--env', `${name}=${value}`]), bundle], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin' } });
  if (opened.status !== 0) throw new Error(`macOS did not open the app: ${opened.stderr.trim()}`);
  for (let tries = 0; tries < 100; tries += 1) {
    const [pid] = running();
    if (pid) return { pid, get exitCode() { return isRunning(pid) ? null : 0; }, kill: (signal) => isRunning(pid) && process.kill(pid, signal) };
    await wait(100);
  }
  throw new Error('the app did not start');
}

function isRunning(pid) {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

/** Builds the program that reads the kernel's figures, which `ps` and `top` leave out, and gives its path. */
export function ensureReader() {
  const built = spawnSync('cargo', ['build', '--quiet', '-p', 'machine-calls', '--example', 'process_use'], { cwd: CARGO_ROOT, stdio: 'inherit' });
  if (built.status !== 0) throw new Error('the program that reads what a process uses did not build');
  const { target_directory: target } = JSON.parse(execFileSync('cargo', ['metadata', '--no-deps', '--format-version=1'], { cwd: CARGO_ROOT, encoding: 'utf8', maxBuffer: 1 << 26 }));
  return join(target, 'debug', 'examples', 'process_use');
}

/** The reader's lines as `{ pid, answerable, bytes, cpuNs, childrenCpuNs, wakeups }`. */
export function parseUses(text) {
  return text.split('\n').filter(Boolean).map((line) => {
    const [pid, answerable, bytes, cpuNs, childrenCpuNs, wakeups] = line.split(' ').map(Number);
    return { pid, answerable, bytes, cpuNs, childrenCpuNs, wakeups };
  });
}

/** Everything that runs for `app` now: itself, what it started, and the WebKit processes macOS holds it answerable for. */
function sample(reader, app) {
  const started = [];
  for (let parents = [app]; parents.length; ) {
    parents = parents.flatMap((pid) => childrenOf(pid));
    started.push(...parents);
  }
  const helpers = webkitHelpers();
  const uses = parseUses(execFileSync(reader, [app, ...started, ...helpers.keys()].map(String), { encoding: 'utf8' }));
  if (uses.some((use) => use.pid === app && use.answerable !== app)) throw new Error('macOS holds another app answerable for this one, so its WebKit processes cannot be told; start it with openApp');
  const own = uses.filter((use) => !helpers.has(use.pid) || use.answerable === app);
  return { t: Date.now(), uses: own.map((use) => ({ ...use, webkit: helpers.get(use.pid) ?? null })) };
}

/**
 * The figures of the budget's first row from samples of one stretch. A process that began within it
 * counts from nothing; one that ended stays with what was last read of it, and what it used after
 * that is in its parent's count of ended children.
 */
export function restFigures(samples, app) {
  const seconds = (samples.at(-1).t - samples[0].t) / 1000;
  const began = new Map(samples[0].uses.map((use) => [use.pid, use]));
  const last = new Map(samples.flatMap((each) => each.uses).map((use) => [use.pid, use]));
  const isRunning = new Set(samples.at(-1).uses.map((use) => use.pid));
  const spent = (field, pids) => pids.reduce((sum, pid) => sum + last.get(pid)[field] - (began.get(pid)?.[field] ?? 0), 0);
  // An ended child of the app is in the app's own count already.
  const counted = [...last.keys()].filter((pid) => pid === app || isRunning.has(pid) || last.get(pid).webkit);
  const cpuNs = spent('cpuNs', counted) + spent('childrenCpuNs', counted);
  return {
    seconds,
    processes: Math.max(...samples.map((each) => each.uses.length)),
    webkit: [...new Set([...last.values()].map((use) => use.webkit).filter(Boolean))].sort(),
    mb: Math.max(...samples.map((each) => each.uses.reduce((sum, use) => sum + use.bytes, 0))) / MB,
    cpuPercent: (100 * cpuNs) / 1e9 / seconds,
    childrenCpuPercent: (100 * spent('childrenCpuNs', counted)) / 1e9 / seconds,
    wakeupsASecond: spent('wakeups', counted) / seconds,
  };
}

/** Lets the app settle for `restS`, then reads it every five seconds for `measureS`. */
export async function readAtRest({ reader, child, restS, measureS }) {
  const runs = () => child.exitCode === null;
  const until = async (end, every) => {
    while (Date.now() < end && runs()) await wait(Math.min(every, Math.max(0, end - Date.now())));
  };
  await until(Date.now() + restS * 1000, 1000);
  const samples = [];
  const end = Date.now() + measureS * 1000;
  while (runs()) {
    const read = sample(reader, child.pid);
    // It may end between the look at it and the read.
    if (read.uses.some((use) => use.pid === child.pid)) samples.push(read);
    if (Date.now() >= end) break;
    await until(Math.min(end, Date.now() + SAMPLE_MS), SAMPLE_MS);
  }
  if (!runs() || samples.length < 2) throw new Error('the app ended while it was at rest');
  return restFigures(samples, child.pid);
}
