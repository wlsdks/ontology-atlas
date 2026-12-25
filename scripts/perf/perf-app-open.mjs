#!/usr/bin/env node
// Opens a generated vault, or a copy of a named folder, in a local build of the macOS app and prints every budget row of
// docs/specs/2026-11-20-performance-strategy.md against scripts/perf/budgets.json.
// Usage: pnpm perf:app-open -- --files=2000 --files=20000 --shape=key [--vault=<dir>] [--walk=map]
//          [--walk=library] [--walk=search] [--vmmap] [--visible [--shots]] [--check] [--build] [--cap=<s>] [--settle=<s>]
//          [--idle=<s>] [--clean]
//        pnpm perf:app-open -- --rest[=<s>] [--settle=<s>] [--check]
// `--rest` opens no folder on screen: it starts the app with no window and one granted folder, leaves it
// alone for 3 minutes (`--settle`) and reads what it costs over the next 10 (lib/at-rest.mjs).
// `--vault=<dir>` also opens a copy of an existing folder (this repository's `docs/ontology`); alone,
// it is the only folder opened.
// The app is built beside the installed one (lib/perf-app.mjs: identifier
// dev.jinan.ontology-atlas.perf) and launched by full path with the desktop verifier's fixture-vault
// environment and HOME set to a scratch folder, so its app data, logs and derived index stay out
// of the installed app's folders; it never touches, kills or relaunches the installed app. Each
// size is opened twice: a first open with no index, then a reopen from the index rows. The page
// probe (lib/page-probe.js) writes its report through the app's own file commands into a scratch
// folder the harness grants; `footprint` samples the app, its WebContent process and any child
// twice a second. WebKit has no long-task entries, so the longest task is the longest gap between
// animation frames. The app runs out of sight, so a person can keep working: its window is fully
// transparent and passes clicks through, and it has no Dock or menu bar icon and never takes the
// focus. macOS still counts the window as visible, so WebKit draws at the display's rate, which the
// probe counts and the run prints; the app also turns WebKit's occlusion check off, so a covered
// window or a locked screen leaves the page visible and its marks recorded. After a minute without
// a change WebKit draws it at half that rate, so a run that measures frames in a walk passes
// `--idle=0`. `--visible` shows the window; only then
// may `--shots` capture it every 20 s. CPU time of each process is read ten times a second; the map's
// `layoutRequested` and `layoutDrawn` marks (world-swap.ts) bound the layout's time and CPU, and
// after `settled` the probe holds an idle window (60 s, `--idle`) in which it runs nothing itself. A
// missing mark exits 1, and so does a page macOS moved to the background tier.
// `--walk=search` types names into the map's palette key by key (lib/keystroke-script.mjs) and times
// each keystroke to the rows drawn for it (lib/search-walk.js); a keystroke never answered exits 1.
// Run one at a time.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import { join } from 'node:path';
import { AT_REST_ENV, ensureReader, openApp, readAtRest } from './lib/at-rest.mjs';
import { printBudgetTable } from './lib/budgets.mjs';
import { childrenOf, footprintCategories, footprints, MACOS_TOOL, processName, vmmapRegions, webkitHelpers } from './lib/macos-memory.mjs';
import { ensurePerfApp, OUT_OF_SIGHT_ENV, PERF_APP_IDENTIFIER, runsOutOfSight, unregisterPerfApp } from './lib/perf-app.mjs';
import { captureWindow } from '../lib/verify-macos/visual-evidence.mjs';
import { parseOnscreenWindows, readOnscreenWindows, windowCaptureTargets } from '../lib/verify-macos/window-accessibility.mjs';
import { searchFigures, typedQueries } from './lib/search-figures.mjs';
import { capSeconds, cleanVaults, listVaultFiles, parseOpenArgs, PERF_WORK, prepareFolderVault, prepareVault } from './lib/vaults.mjs';

if (process.platform !== 'darwin') {
  console.error('perf:app-open measures the macOS app (footprint and vmmap are macOS tools)');
  process.exit(2);
}
const options = parseOpenArgs(process.argv.slice(2), { walks: ['map', 'library', 'search'] });
const VISIBLE = Boolean(options.extra.visible);
if (options.extra.shots && !VISIBLE) throw new Error('--shots needs --visible: there is nothing to capture of a transparent window');
if (!VISIBLE && !runsOutOfSight()) throw new Error('this checkout\'s app cannot run out of sight and would open a window in front of the person; apply that change first, or pass --visible');
const HOME = join(PERF_WORK, 'app-home');
const REPORTS = join(PERF_WORK, 'app-reports');
const GRANTS = join(HOME, 'Library', 'Application Support', PERF_APP_IDENTIFIER, 'granted-vault-roots.json');
const INDEX = join(HOME, 'Library', 'Caches', 'dev.jinan.ontology-atlas', 'vault-index');
const RUNS = join(PERF_WORK, 'runs');
const SAMPLE_MS = 500;
const CPU_SAMPLE_MS = 100;
/** macOS runs a process it has moved to the background tier at this scheduling priority. */
const BACKGROUND_PRIORITY = 4;
const IDLE_S = options.extra.idle === undefined ? 60 : Number(options.extra.idle);
if (!Number.isFinite(IDLE_S) || IDLE_S < 0) throw new Error(`--idle must be a number of seconds, got ${options.extra.idle}`);
/** Seconds the app is read at rest, or null for a run that opens folders. */
const REST_S = options.extra.rest === undefined ? null : options.extra.rest === true ? 600 : Number(options.extra.rest);
if (REST_S !== null && !(REST_S >= 10)) throw new Error(`--rest must be at least 10 seconds, got ${options.extra.rest}`);
const REST_SETTLE_S = process.argv.some((arg) => arg.startsWith('--settle=')) ? options.settleS : 180;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
mkdirSync(RUNS, { recursive: true });

if (options.clean) cleanVaults();
mkdirSync(REPORTS, { recursive: true });
const app = ensurePerfApp({ reportDir: realpathSync(REPORTS), rebuild: Boolean(options.extra.build) });
// Out of sight the app turns WebKit's occlusion check off, so only a shown window's page hides.
if (VISIBLE && screenLocked()) console.log('The screen is locked: WebKit hides the page, so the map, frames and walks cannot be measured; footprint and census times still are.');
console.log(`app-open perf · ${cpus().length} cores · load ${loadavg().map((n) => n.toFixed(1)).join(' ')} · ${app.bundle}`);
for (const [name, value] of Object.entries(app.environment)) console.log(`launch environment from the bundle's LSEnvironment: ${name}=${value}`);

const reports = new Map();
/** Reads every page report the probe wrote into the report folder. */
function readReports() {
  for (const name of readdirSync(REPORTS)) {
    if (!name.startsWith('page-')) continue;
    try {
      const report = JSON.parse(readFileSync(join(REPORTS, name), 'utf8'));
      reports.set(report.page, report);
    } catch {}
  }
}

let child = null;
const quit = async () => {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  for (let i = 0; i < 50 && child.exitCode === null; i += 1) await sleep(100);
  if (child.exitCode === null) child.kill('SIGKILL');
};
// Out of sight, an app left running would never be noticed, so every way to stop the run ends it.
for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
  process.on(signal, async () => {
    await quit();
    process.exit(code);
  });
}

let broken = 0;
const missingMarks = [];
try {
  if (REST_S !== null) broken += await measureAtRest(options.vaults.length ? prepareFolderVault(options.vaults[0]) : prepareVault(options.files[0], options.shapes[0]));
  else for (const folder of options.vaults) broken += await measure(prepareFolderVault(folder));
  if (REST_S === null) for (const shape of options.shapes) for (const files of options.files) broken += await measure(prepareVault(files, shape));
} finally {
  await quit();
  // Everything the perf app wrote lives under the scratch HOME, plus what macOS keeps per identifier.
  rmSync(HOME, { recursive: true, force: true });
  rmSync(REPORTS, { recursive: true, force: true });
  for (const folder of ['Caches', 'WebKit', 'HTTPStorages', 'Saved Application State', 'Logs', 'Application Support']) {
    const home = process.env.HOME;
    rmSync(join(home, 'Library', folder, PERF_APP_IDENTIFIER), { recursive: true, force: true });
    rmSync(join(home, 'Library', folder, `${PERF_APP_IDENTIFIER}.savedState`), { recursive: true, force: true });
  }
  unregisterPerfApp();
}
for (const missing of missingMarks) console.error(`missing mark: ${missing}`);
if (options.check && broken > 0) console.error(`${broken} budget row(s) over their limit`);
if (missingMarks.length > 0 || (options.check && broken > 0)) process.exit(1);

/** Cumulative CPU seconds (user + system) of each live pid, from `ps`'s `[[dd-]hh:]mm:ss.cc`. */
function cpuSeconds(pids) {
  const found = {};
  if (!pids.length) return found;
  // `ps` exits 1 when one pid has ended and still prints the others.
  const out = spawnSync('/bin/ps', ['-o', 'pid=,time=', '-p', pids.join(',')], { encoding: 'utf8' }).stdout ?? '';
  for (const line of out.split('\n')) {
    const match = line.trim().match(/^(\d+)\s+(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/);
    if (!match) continue;
    const [, pid, days = 0, hours = 0, minutes, secs] = match;
    found[pid] = ((Number(days) * 24 + Number(hours)) * 60 + Number(minutes)) * 60 + Number(secs);
  }
  return found;
}

/** The scheduling priority of each live pid. */
function priorities(pids) {
  if (!pids.length) return {};
  const out = spawnSync('/bin/ps', ['-o', 'pid=,pri=', '-p', pids.join(',')], { encoding: 'utf8' }).stdout ?? '';
  return Object.fromEntries([...out.matchAll(/(\d+)\s+(\d+)/g)].map(([, pid, priority]) => [pid, Number(priority)]));
}

/** Seconds after launch at which macOS moved the WebView's page to the background tier, or null. */
function demotedAt(run) {
  const demoted = run.samples.find((sample) => run.webContent.some((pid) => sample.priority[pid] <= BACKGROUND_PRIORITY));
  return demoted ? (demoted.t - run.launchedAt) / 1000 : null;
}

function typedQueriesOf(directory) {
  return typedQueries(directory, listVaultFiles(directory).filter((file) => file.endsWith('.md')));
}

/** As if the person had opened these folders before: a fresh app data folder has no grant. */
function grant(folders) {
  mkdirSync(join(GRANTS, '..'), { recursive: true });
  writeFileSync(GRANTS, JSON.stringify(folders.map((folder) => realpathSync(folder))));
}

async function measureAtRest(vault) {
  const { shape, files } = vault;
  const reader = ensureReader();
  console.log(`\n## At rest: no window, ${files.toLocaleString('en-US')} files granted · ${REST_SETTLE_S} s to settle, ${REST_S} s read`);
  grant([vault.dir]);
  // As the page would have left it: the person lets the session list be read.
  writeFileSync(join(GRANTS, '..', 'session-list.json'), JSON.stringify({ format: 1, isRead: true }));
  child = await openApp({ ...app, env: { HOME, ONTOLOGY_ATLAS_VERIFY_WEBVIEW: '1', [OUT_OF_SIGHT_ENV]: '1', [AT_REST_ENV]: '1' } });
  const rest = await readAtRest({ reader, child, restS: REST_SETTLE_S, measureS: REST_S });
  await quit();
  const over = printBudgetTable({
    command: 'perf:app-open',
    shape,
    files,
    measured: {
      'rest-processes': { value: rest.processes, note: rest.webkit.length ? `WebKit runs: ${rest.webkit.join(', ')}` : null },
      'rest-footprint': rest.mb,
      'rest-cpu': rest.cpuPercent,
      'rest-wakeups': rest.wakeupsASecond,
    },
    only: (row) => row.walk === 'rest',
  });
  console.log(`\nRead over ${rest.seconds.toFixed(0)} s: ${rest.mb.toFixed(1)} MB at most, ${rest.cpuPercent.toFixed(4)}% of a core (${rest.childrenCpuPercent.toFixed(4)}% of it by programs that ended), ${rest.wakeupsASecond.toFixed(2)} wakeups a second; load ${loadavg()[0].toFixed(1)}.`);
  console.log('The menu bar icon is not made in this run; it added 3.4 MB when it was read by itself.');
  return over.length;
}

/** One launch: samples until the probe says its walks are done, the cap passes, or the app exits. */
async function launch(vault, { walks, idleS, capMs, label, composition }) {
  reports.clear();
  for (const name of readdirSync(REPORTS)) rmSync(join(REPORTS, name), { force: true });
  // Without a grant the app shows its chooser instead of reopening the folder.
  grant([vault.dir, REPORTS]);
  const config = { walks, settleMs: options.settleS * 1000, idleMs: idleS * 1000, capMs, expectConcepts: vault.census, library: { capMs: 180000, settleMs: 10000 }, search: { queries: walks.includes('search') ? typedQueriesOf(vault.dir) : [] } };
  writeFileSync(join(REPORTS, 'config.json'), JSON.stringify(config));
  const before = new Set(webkitHelpers().keys());
  mkdirSync(HOME, { recursive: true });
  const launchedAt = Date.now();
  child = spawn(app.executable, [], {
    cwd: join(app.bundle, 'Contents', 'MacOS'),
    env: {
      ...process.env,
      ...app.environment,
      HOME,
      ONTOLOGY_ATLAS_VERIFY_WEBVIEW: '1',
      ONTOLOGY_ATLAS_VERIFY_VAULT: vault.dir,
      ONTOLOGY_ATLAS_VERIFY_WINDOW_SIZE: '1512x900',
      ...(VISIBLE ? {} : { [OUT_OF_SIGHT_ENV]: '1' }),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  child.stdout.on('data', (chunk) => {
    stdout += chunk;
  });
  child.stderr.on('data', () => {});
  const helpers = new Map();
  const childNames = {};
  const samples = [];
  const cpuSamples = [];
  let exitedAt = null;
  child.once('exit', () => {
    exitedAt = Date.now();
  });
  const shots = [];
  let lastShot = 0;
  let lastFootprint = 0;
  while (Date.now() - launchedAt < capMs && exitedAt === null) {
    for (const [pid, kind] of webkitHelpers()) if (!before.has(pid) && !helpers.has(pid)) helpers.set(pid, { kind, firstSeen: Date.now() });
    const tracked = [child.pid, ...helpers.keys(), ...new Set(samples.at(-1)?.kids ?? [])];
    cpuSamples.push({ t: Date.now(), byPid: cpuSeconds(tracked) });
    if (Date.now() - lastFootprint < SAMPLE_MS) {
      await sleep(CPU_SAMPLE_MS);
      continue;
    }
    lastFootprint = Date.now();
    if (options.extra.shots && Date.now() - lastShot >= 20000) {
      lastShot = Date.now();
      const window = windowCaptureTargets(parseOnscreenWindows(readOnscreenWindows(), [child.pid]))[0];
      const shot = window ? captureWindow(window, { keepPath: join(RUNS, `${label}-${Math.round((lastShot - launchedAt) / 1000)}s.png`) }) : null;
      if (shot?.artifactPath) shots.push(shot.artifactPath);
    }
    const kids = childrenOf(child.pid);
    for (const pid of kids) childNames[pid] ??= processName(pid);
    const pids = [child.pid, ...helpers.keys(), ...kids];
    const measured = footprints(pids);
    samples.push({ t: Date.now(), byPid: Object.fromEntries([...measured].map(([pid, value]) => [pid, value])), priority: priorities(pids), kids });
    readReports();
    const current = latestPage();
    if (current?.marks.walksDone !== undefined) break;
    await sleep(CPU_SAMPLE_MS);
  }
  const webContent = [...helpers].filter(([, helper]) => helper.kind === 'WebContent').map(([pid]) => pid);
  const liveWebContent = webContent.filter((pid) => samples.at(-1)?.byPid[pid]);
  const extra = {};
  if (composition && exitedAt === null) {
    for (const pid of [...liveWebContent, child.pid]) {
      const categories = footprintCategories(pid);
      const regions = vmmapRegions(pid);
      const raw = join(RUNS, `${label}-${pid}.vmmap.txt`);
      writeFileSync(raw, `${categories.raw}\n\n${regions.raw}`);
      extra[pid] = { name: processName(pid), categories: categories.rows, regions: regions.rows, errors: [categories.error, regions.error].filter(Boolean), raw };
    }
  }
  const crashedAt = exitedAt;
  const final = await quitAndRead();
  const stdoutPath = join(RUNS, `${label}.stdout.txt`);
  writeFileSync(stdoutPath, stdout);
  return { pid: child.pid, launchedAt, exitedAt: crashedAt, helpers: Object.fromEntries(helpers), webContent, childNames, samples, cpuSamples, page: final, extra, shots, stdoutPath };

  async function quitAndRead() {
    readReports();
    const page = latestPage();
    await quit();
    return page;
  }
}

function screenLocked() {
  const session = spawnSync(MACOS_TOOL.ioreg, ['-n', 'Root', '-d1', '-a'], { encoding: 'utf8' }).stdout ?? '';
  return /<key>CGSSessionScreenIsLocked<\/key>\s*<true\/>/.test(session);
}

/** The report of the last page that opened the vault; earlier pages are the verifier's reloads. */
function latestPage() {
  const pages = [...reports.values()].sort((a, b) => a.timeOrigin - b.timeOrigin);
  return pages.filter((page) => page.marks.firstConcepts !== undefined).at(-1) ?? pages.at(-1) ?? null;
}

function median(values) {
  const sorted = values.filter((v) => typeof v === 'number').sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;
}

/** Median footprint of `pids` over samples in [from, to] epoch ms, summed across pids per sample. */
function steadyMb(run, pids, from, to) {
  return median(run.samples.filter((s) => s.t >= from && s.t <= to).map((s) => {
    const values = pids.map((pid) => s.byPid[pid]?.mb).filter((v) => typeof v === 'number');
    return values.length ? values.reduce((a, b) => a + b, 0) : null;
  }));
}

/** The largest footprint of `pids` together in one sample, so it is a total the app really reached. */
function totalPeakMb(run, pids) {
  let peak = null;
  for (const s of run.samples) {
    const values = pids.map((pid) => s.byPid[pid]?.mb).filter((v) => typeof v === 'number');
    const total = values.length ? values.reduce((a, b) => a + b, 0) : null;
    if (total !== null && (peak === null || total > peak)) peak = total;
  }
  return peak;
}

/** The kernel's peak is for a process's life, so `until` (epoch ms) reads the peak reached by then. */
function peakMb(run, pids, until = Infinity) {
  let peak = null;
  for (const s of run.samples) if (s.t <= until) for (const pid of pids) {
    const value = s.byPid[pid]?.peakMb ?? s.byPid[pid]?.mb;
    if (typeof value === 'number' && (peak === null || value > peak)) peak = value;
  }
  return peak;
}

/**
 * The layout that drew the settled map: the last build whose world swapped in by `settled`, as
 * `{ requested, drawn, ms }` in page time. Null when no build swapped in.
 */
function settledLayout(run) {
  const pairs = run.page?.layouts?.pairs ?? [];
  const settled = run.page?.marks.settled;
  return (settled === undefined ? pairs : pairs.filter((pair) => pair.drawn <= settled)).at(-1) ?? null;
}

/**
 * CPU seconds each of `pids` spent from the last CPU sample at or before `from` to the first at or
 * after `to` (epoch ms), so the window holds the whole interval and at most a sample more each side.
 * A pid missing from either sample is left out.
 */
function cpuAcross(run, pids, from, to) {
  const start = run.cpuSamples.filter((sample) => sample.t <= from).at(-1);
  const end = run.cpuSamples.find((sample) => sample.t >= to);
  if (!start || !end) return null;
  const byPid = {};
  for (const pid of pids) {
    const before = start.byPid[pid];
    const after = end.byPid[pid];
    if (before !== undefined && after !== undefined) byPid[pid] = after - before;
  }
  return { byPid, windowMs: end.t - start.t };
}

function processLabel(run, pid) {
  if (Number(pid) === run.pid) return `app ${pid}`;
  return `${run.helpers[pid]?.kind ?? run.childNames[pid] ?? 'child'} ${pid}`;
}

async function measure(vault) {
  const { shape, files } = vault;
  const capMs = capSeconds(files, options.walks, options.capS, IDLE_S) * 1000;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  console.log(`\n## ${shape} · ${files.toLocaleString('en-US')} files (${vault.nodes} concepts) · cap ${capMs / 1000} s`);
  rmSync(INDEX, { recursive: true, force: true });
  const first = await launch(vault, { walks: options.walks, idleS: IDLE_S, capMs, label: `app-${shape}-${files}-${stamp}-first`, composition: Boolean(options.extra.vmmap) || files <= 2000 });
  await sleep(2000);
  const reopen = await launch(vault, { walks: [], idleS: 0, capMs: capSeconds(files, [], options.capS) * 1000, label: `app-${shape}-${files}-${stamp}-reopen`, composition: false });

  const at = (run, mark) => (run.page?.marks[mark] !== undefined ? run.page.timeOrigin + run.page.marks[mark] : null);
  const seconds = (run, mark) => (run.page?.marks[mark] !== undefined ? run.page.marks[mark] / 1000 : null);
  const settleEnd = at(first, 'settled');
  const wc = first.webContent;
  const webSteady = settleEnd ? steadyMb(first, wc, settleEnd - 10000, settleEnd) : null;
  const mainPid = first.pid;
  const mainSteady = settleEnd ? steadyMb(first, [mainPid], settleEnd - 10000, settleEnd) : null;
  const libraryQuiet = at(first, 'libraryQuiet');
  const libraryMb = libraryQuiet ? steadyMb(first, wc, libraryQuiet - 5000, libraryQuiet) : null;
  const kids = [...new Set(first.samples.flatMap((s) => s.kids))];
  const segments = first.page?.segments ?? {};
  const nav = ['pan', 'zoom', 'hover', 'drag'].map((name) => segments[name]).filter(Boolean);
  const crashed = (run) => (run.exitedAt !== null ? `the app exited after ${((run.exitedAt - run.launchedAt) / 1000).toFixed(0)} s` : null);
  const layout = settledLayout(first);
  const layoutPids = [mainPid, ...wc];
  const layoutCpu = layout && first.page ? cpuAcross(first, layoutPids, first.page.timeOrigin + layout.requested, first.page.timeOrigin + layout.drawn) : null;
  const layoutCpuS = layoutCpu ? Object.values(layoutCpu.byPid).reduce((sum, value) => sum + value, 0) : null;
  const idleStart = at(first, 'idleStart');
  const idleEnd = at(first, 'idleEnd');
  const idleCpu = idleStart !== null && idleEnd !== null ? cpuAcross(first, Object.keys(first.cpuSamples.at(-1)?.byPid ?? {}), idleStart, idleEnd) : null;
  const idlePercent = (pid) => (idleCpu?.byPid[pid] !== undefined ? (idleCpu.byPid[pid] / (idleCpu.windowMs / 1000)) * 100 : null);
  const idleBusiest = idleCpu ? Math.max(...layoutPids.map(idlePercent).filter((value) => value !== null)) : null;
  const where = `${shape} ${files} files, first open`;
  if (!first.page?.layouts) missingMarks.push(`${where}: the probe saw no layout marks (no PerformanceObserver for marks)`);
  else if (!layout) missingMarks.push(`${where}: no layoutRequested followed by layoutDrawn before settled`);
  if (IDLE_S > 0 && (idleStart === null || idleEnd === null)) missingMarks.push(`${where}: no idle window (idleStart/idleEnd)`);
  const typed = searchFigures(first.page?.search?.samples);
  if (options.walks.includes('search')) {
    if (!typed) missingMarks.push(`${where}: the search walk typed nothing`);
    else if (typed.unanswered > 0) missingMarks.push(`${where}: ${typed.unanswered} of ${typed.keystrokes} keystrokes were never answered`);
  }
  const searchNote = typed?.unanswered ? `${typed.unanswered} of ${typed.keystrokes} keystrokes never answered` : null;
  const demoted = demotedAt(first);
  if (demoted !== null) missingMarks.push(`${where}: macOS moved the WebView's page to the background tier ${demoted.toFixed(0)} s after launch, so the timings after that are not the app's`);
  const webContentDied = wc.length > 1 ? `${wc.length} WebContent processes in one launch (a WebView crash restarts it)` : null;

  const report = { shape, files, concepts: vault.nodes, vaultDir: vault.dir, first, reopen, load: loadavg() };
  const reportPath = join(RUNS, `app-${shape}-${files}-${stamp}.json`);
  writeFileSync(reportPath, JSON.stringify(report, null, 2));

  const over = printBudgetTable({
    command: 'perf:app-open',
    shape,
    files,
    measured: {
      'app-webview-steady': webSteady,
      'app-webview-peak': { value: peakMb(first, wc), note: webContentDied },
      'app-webview-library-added': libraryMb !== null && webSteady !== null ? libraryMb - webSteady : null,
      'app-main-steady': mainSteady,
      'app-steady-sum': settleEnd ? steadyMb(first, [mainPid, ...wc], settleEnd - 10000, settleEnd) : null,
      'app-main-peak': mainPid ? peakMb(first, [mainPid]) : null,
      'first-concepts-app-reopen': seconds(reopen, 'firstConcepts'),
      'loaded-app-reopen': seconds(reopen, 'loaded'),
      'loaded-first-open': seconds(first, 'loaded'),
      'longest-task': first.page?.longestGap?.ms ?? null,
      'frame-p95': nav.length ? Math.max(...nav.map((s) => s.intervalP95 ?? 0)) : null,
      'row-pick-first-frame': first.page?.rowPick?.firstFrameMs ?? null,
      'name-search-p95': { value: typed?.rows.p95 ?? null, note: searchNote },
      'name-search-max': { value: typed?.rows.max ?? null, note: searchNote },
      'flat-layout-settled': layout ? layout.ms / 1000 : null,
      'flat-layout-cpu': { value: layoutCpuS, note: layoutCpu ? `window ${layoutCpu.windowMs} ms of CPU samples around it` : null },
      'idle-cpu': Number.isFinite(idleBusiest) ? idleBusiest : null,
    },
    only: (row) => row.walk !== 'rest',
    notes: {
      'app-webview-steady': crashed(first) ?? 'not loaded within the cap',
      'app-webview-library-added': options.walks.includes('library') ? (crashed(first) ?? (first.page?.log ?? []).slice(-1)[0] ?? 'the Library did not settle') : 'add --walk=library',
      'first-concepts-app-reopen': crashed(reopen) ?? 'the reopen did not show concepts within the cap',
      'loaded-app-reopen': crashed(reopen) ?? 'the reopen did not load within the cap',
      'loaded-first-open': crashed(first) ?? 'not loaded within the cap',
      'frame-p95': options.walks.includes('map') ? 'the map walk did not finish' : 'add --walk=map',
      'row-pick-first-frame': options.walks.includes('library') ? (first.page?.log ?? []).slice(-1)[0] ?? 'no row picked' : 'add --walk=library',
      'name-search-p95': options.walks.includes('search') ? (crashed(first) ?? 'the search walk typed nothing') : 'add --walk=search',
      'name-search-max': options.walks.includes('search') ? (crashed(first) ?? 'the search walk typed nothing') : 'add --walk=search',
      'flat-layout-settled': crashed(first) ?? 'missing mark: no layoutRequested then layoutDrawn',
      'flat-layout-cpu': crashed(first) ?? 'missing mark: no layoutRequested then layoutDrawn',
      'idle-cpu': IDLE_S > 0 ? (crashed(first) ?? 'missing mark: the idle window did not run') : 'the idle window is off (--idle=0)',
    },
  });

  console.log('\nMeasured beside the budgets:');
  const firstPage = first.page;
  for (const [name, run] of [['first open', first], ['reopen', reopen]]) {
    const hiddenS = (run.page?.hiddenMs ?? 0) / 1000;
    console.log(`- ${name}: census shown ${fmt(seconds(run, 'censusShown'), 's')}, complete ${fmt(seconds(run, 'censusComplete'), 's')}; page hidden for ${hiddenS.toFixed(0)} s${hiddenS > 1 ? ' (screen locked or window covered: no map, frame or walk figures)' : ''}`);
  }
  console.log(`- first open: first concepts ${fmt(seconds(first, 'firstConcepts'), 's')}, loaded ${fmt(seconds(first, 'loaded'), 's')} from the page's start; the page started ${firstPage ? ((firstPage.timeOrigin - first.launchedAt) / 1000).toFixed(1) : 'n/a'} s after launch (the verifier seeds the folder and reloads)`);
  console.log(`- reopen: first concepts ${fmt(seconds(reopen, 'firstConcepts'), 's')}, loaded ${fmt(seconds(reopen, 'loaded'), 's')}; WebView steady ${fmt(steadyMb(reopen, reopen.webContent, (at(reopen, 'settled') ?? 0) - 10000, at(reopen, 'settled') ?? 0), 'MB')}, peak ${fmt(peakMb(reopen, reopen.webContent), 'MB')}`);
  for (const [name, run] of [['first open', first], ['reopen', reopen]]) {
    const both = [run.pid, ...run.webContent];
    const settled = at(run, 'settled');
    console.log(`- ${name}, app and WebView together in one sample: peak ${fmt(totalPeakMb(run, both), 'MB')}, steady ${fmt(settled ? steadyMb(run, both, settled - 10000, settled) : null, 'MB')}`);
  }
  const rate = firstPage?.frameRate;
  const perSecond = (value) => (value === undefined ? 'n/a' : `${value} a second`);
  console.log(`- animation frames: ${perSecond(rate?.settled)} on the settled map${options.walks.length ? `, ${perSecond(rate?.beforeWalks)} just before the walks` : ''}${VISIBLE ? '' : '; the window is out of sight'}`);
  console.log(`- frame gaps over 50 ms after first paint (first open): ${firstPage?.gapsOver50 ?? 'n/a'}; the longest ${firstPage?.longestGap ? `${firstPage.longestGap.ms} ms at ${(firstPage.longestGap.at / 1000).toFixed(1)} s${firstPage.longestGap.segment ? ` in ${firstPage.longestGap.segment}` : ''}` : 'n/a'}`);
  for (const gap of (firstPage?.gaps ?? []).slice(0, 6)) console.log(`  - ${gap.ms} ms at ${(gap.at / 1000).toFixed(1)} s${gap.segment ? ` (${gap.segment})` : ''}`);
  const layouts = first.page?.layouts;
  if (layouts) console.log(`- first open: ${layouts.pairs.length} world build(s) drawn, ${layouts.cancelled} cancelled by a newer one${layouts.pending !== null ? ', one still running' : ''}; the settled map's layout ${layout ? `${layout.ms} ms from ${(layout.requested / 1000).toFixed(2)} s` : 'n/a'}`);
  if (layoutCpu) console.log(`- CPU across that layout: ${Object.entries(layoutCpu.byPid).map(([pid, cpuS]) => `${processLabel(first, pid)} ${(cpuS * 1000).toFixed(0)} ms`).join(', ')} (samples ${layoutCpu.windowMs} ms apart)`);
  const reopenLayout = settledLayout(reopen);
  if (reopenLayout) console.log(`- reopen: the settled map's layout ${reopenLayout.ms} ms`);
  if (idleCpu) console.log(`- idle window ${(idleCpu.windowMs / 1000).toFixed(1)} s, CPU per process: ${Object.keys(idleCpu.byPid).map((pid) => `${processLabel(first, pid)} ${idlePercent(pid).toFixed(2)} %`).join(', ')}`);
  for (const [name, s] of Object.entries(segments)) {
    console.log(`- walk ${name}: ${s.frames} frames, interval p95 ${fmt(s.intervalP95, 'ms')} max ${fmt(s.intervalMax, 'ms')}, rAF work p95 ${fmt(s.workP95, 'ms')} max ${fmt(s.workMax, 'ms')}${s.error ? `, error ${s.error}` : ''}`);
  }
  if (firstPage?.rowPick) console.log(`- row pick ${firstPage.rowPick.label}: first frame ${fmt(firstPage.rowPick.firstFrameMs, 'ms')}, press handled in ${fmt(firstPage.rowPick.pressMs, 'ms')}`);
  if (typed) {
    const spread = ({ p50, p95, max }) => `p50 ${fmt(p50, 'ms')}, p95 ${fmt(p95, 'ms')}, largest ${fmt(max, 'ms')}`;
    console.log(`- name search, ${typed.keystrokes} keystrokes: to the rows ${spread(typed.rows)}; the bridge round trip alone ${spread(typed.invoke)}; ${typed.unchanged} answer(s) left the list as it was, ${typed.unanswered} never came (WebKit's clock rounds to 1 ms)`);
  }
  if (at(first, 'libraryNav') !== null) console.log(`- WebView peak before the Library walk ${fmt(peakMb(first, wc, at(first, 'libraryNav')), 'MB')}, by the end of it ${fmt(peakMb(first, wc), 'MB')}`);
  if (libraryMb !== null) console.log(`- WebView with the Library open ${libraryMb.toFixed(0)} MB`);
  console.log(`- processes: app ${mainPid} (peak ${fmt(mainPid ? peakMb(first, [mainPid]) : null, 'MB')}); WebKit ${Object.entries(first.helpers).map(([pid, helper]) => `${helper.kind} ${pid} (peak ${fmt(peakMb(first, [Number(pid)]), 'MB')})`).join(', ')}; children of the app: ${kids.length ? kids.map((pid) => `${first.childNames[pid] || '?'} ${pid} (peak ${fmt(peakMb(first, [pid]), 'MB')})`).join(', ') : 'none'}`);
  for (const [pid, processDetails] of Object.entries(first.extra)) {
    console.log(`- composition of ${processDetails.name} ${pid} at the end of the first open (footprint categories, dirty MB):`);
    for (const row of processDetails.categories) console.log(`  - ${String(row.dirtyMb).padStart(8)}  ${row.category} (${row.regions} regions)`);
    console.log('  vmmap --summary regions (dirty + swapped MB):');
    for (const row of processDetails.regions) console.log(`  - ${String((row.dirtyMb + row.swappedMb).toFixed(1)).padStart(8)}  ${row.region}`);
    for (const error of processDetails.errors) console.log(`  - error: ${error}`);
    console.log(`  raw: ${processDetails.raw}`);
  }
  for (const line of (firstPage?.log ?? []).slice(-5)) console.log(`- probe: ${line}`);
  if (!firstPage) console.log(`- the probe never reported; app stdout ${first.stdoutPath}`);
  for (const shot of [...first.shots, ...reopen.shots]) console.log(`- window capture ${shot}`);
  console.log(`- report ${reportPath}`);
  return over.length;
}

function fmt(value, unit) {
  if (value === null || value === undefined || Number.isNaN(value)) return 'n/a';
  return `${unit === 'MB' ? value.toFixed(0) : unit === 's' ? value.toFixed(2) : value.toFixed(1)} ${unit}`;
}
