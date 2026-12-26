// What the app costs while nobody looks (docs/specs/2026-12-25-atlas-at-rest.md): it is started with
// no window, or its window is closed, then it is left alone and read from outside, its helpers and
// ended children with it.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { printBudgetTable, rowsOf } from './budgets.mjs';
import { childrenOf, webkitHelpers } from './macos-memory.mjs';
import { OUT_OF_SIGHT_ENV } from './perf-app.mjs';

/** `never-opened` starts the app with no window, `closed` makes it and closes it again (`src-tauri/src/app_shell/webview_verify.rs`). */
const AT_REST_ENV = 'ONTOLOGY_ATLAS_VERIFY_AT_REST';
const MB = 1048576;
/** A cold page has 45 seconds in the app before its window closes, and WebKit's processes 15 after. */
const PAGE_COMES_WITHIN_MS = 60_000;
const PAGE_GOES_WITHIN_MS = 180_000;
const SAMPLE_MS = 5000;
const CARGO_ROOT = fileURLToPath(new URL('../../../src-tauri', import.meta.url));

/**
 * Starts the app as Finder does and gives it as `{ pid, exitCode, kill }`. One started from a terminal
 * is the terminal's to macOS, and its WebKit processes with it, so none could be told to be the app's.
 * `open` hands on the variables it was given, so it is given none of this shell's.
 */
async function openApp({ bundle, executable, env }) {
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
function ensureReader() {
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
async function readAtRest({ reader, child, restS, measureS }) {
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

/** Whether a page of the app runs, by the processes WebKit started for it. */
const hasPage = (reader, app) => sample(reader, app).uses.some((use) => use.webkit);

/** Waits until the page of a window that closes by itself came and went. */
async function pageCameAndWent(reader, child) {
  const untilPage = async (isThere, withinMs) => {
    for (const end = Date.now() + withinMs; Date.now() < end; await wait(500)) {
      if (child.exitCode !== null) throw new Error('the app ended before its window was closed, or with it');
      if (hasPage(reader, child.pid) === isThere) return true;
    }
    return false;
  };
  if (!(await untilPage(true, PAGE_COMES_WITHIN_MS))) throw new Error('no page was seen, so nothing was closed and nothing is proven');
  if (!(await untilPage(false, PAGE_GOES_WITHIN_MS))) console.log(`The page still runs ${PAGE_GOES_WITHIN_MS / 1000} s after it was seen; it is read as it is.`);
}

/**
 * Runs `app` out of sight with `HOME` in the scratch folder `home` and `vault` granted, `state` being
 * `closed` or `never-opened`, prints the first row of the budget and gives the rows over their limit.
 * `started` is handed the running app, so that the caller can end it whatever happens.
 */
export async function measureAtRest({ app, identifier, home, vault, state, settleS, measureS, started }) {
  const reader = ensureReader();
  console.log(`\n## At rest: ${state === 'closed' ? 'the window closed' : 'no window yet'}, ${vault.files.toLocaleString('en-US')} files · ${settleS} s to settle, ${measureS} s read`);
  const appData = join(home, 'Library', 'Application Support', identifier);
  mkdirSync(appData, { recursive: true });
  // As if the person had opened the folder before and let the session list be read.
  writeFileSync(join(appData, 'granted-vault-roots.json'), JSON.stringify([realpathSync(vault.dir)]));
  writeFileSync(join(appData, 'session-list.json'), JSON.stringify({ format: 1, isRead: true }));
  const env = { HOME: home, ONTOLOGY_ATLAS_VERIFY_WEBVIEW: '1', ONTOLOGY_ATLAS_VERIFY_VAULT: vault.dir, [OUT_OF_SIGHT_ENV]: '1', [AT_REST_ENV]: state };
  const child = await openApp({ ...app, env });
  started(child);
  if (state === 'closed') await pageCameAndWent(reader, child);
  const rest = await readAtRest({ reader, child, restS: settleS, measureS });
  const figures = { 'rest-processes': rest.processes, 'rest-footprint': rest.mb, 'rest-cpu': rest.cpuPercent, 'rest-wakeups': rest.wakeupsASecond };
  const budgeted = rowsOf('rest').map((row) => row.id);
  const unread = Object.keys(figures).filter((id) => !Number.isFinite(figures[id]) || !budgeted.includes(id));
  if (unread.length > 0 || budgeted.length !== Object.keys(figures).length) throw new Error(`a figure of the budget was not read or has no limit: ${unread.join(', ') || budgeted.join(', ')}`);
  const over = printBudgetTable({
    command: 'perf:app-open',
    shape: vault.shape,
    files: vault.files,
    measured: {
      ...figures,
      'rest-processes': { value: rest.processes, note: rest.webkit.length ? `WebKit runs: ${rest.webkit.join(', ')}` : null },
    },
    only: (row) => row.walk === 'rest',
  });
  console.log(`\nRead over ${rest.seconds.toFixed(0)} s: ${rest.mb.toFixed(1)} MB at most, ${rest.cpuPercent.toFixed(4)}% of a core (${rest.childrenCpuPercent.toFixed(4)}% of it by programs that ended), ${rest.wakeupsASecond.toFixed(2)} wakeups a second; load ${loadavg()[0].toFixed(1)}.`);
  console.log('The menu bar icon is not made in this run; it added 3.4 MB when it was read by itself.');
  return over;
}
