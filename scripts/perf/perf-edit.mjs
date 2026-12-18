#!/usr/bin/env node
// What one saved file costs the page of the installed app, in headless Chromium: no window opens and
// the app never runs. The folder is served by the faked app runtime, whose changed file sends the
// watcher's own event, and the map is laid out by the app's Rust (`site-data`). Counts are the
// result; times are Chromium's, not the app's WebKit, and mean something only on a quiet machine.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { cpus, loadavg } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from '@playwright/test';

import { loadDesktopHarness, openFolderInApp, waitForAppScreen } from '../lib/desktop-app/open-folder-in-app.mjs';
import { APP_FOLDER } from '../lib/web/built-folders.mjs';
import { EDIT_KINDS, datedPathsOf, editOf, editTable, installEditProbe, parseEditArgs, summarizeSamples, traceLines } from './lib/edit-walk.mjs';
import { scaleVaultFiles } from './lib/vaults.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DAY_MS = 24 * 60 * 60 * 1000;
/** No event for this long ends a save. Every step of a save starts within a few frames of the last one. */
const QUIET_MS = 1_500;
/** What one frame has at 60 a second. */
const FRAME_MS = 1000 / 60;
const SETTLE_LIMIT_MS = 180_000;

const options = parseEditArgs(process.argv.slice(2));

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

async function serveApp(folder) {
  const port = await freePort();
  const server = spawn(
    process.execPath,
    ['scripts/web/serve-built-folder.mjs', `--port=${port}`, `--dir=${folder}`, '--fallback=index.html'],
    { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] },
  );
  process.on('exit', () => server.kill());
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 30_000;
  while (!(await fetch(`${base}/`).then((answer) => answer.ok, () => false))) {
    if (Date.now() > deadline) throw new Error(`the app folder ${folder} was not served within 30 s`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return { base, stop: () => server.kill() };
}

async function measure(browser, build, base, fileCount) {
  const files = scaleVaultFiles(fileCount, options.shape);
  const { DESKTOP_VAULT_ROOT } = await loadDesktopHarness();
  const context = await browser.newContext({ viewport: { width: 1512, height: 900 } });
  const page = await context.newPage();
  const faults = [];
  page.on('pageerror', (error) => faults.push(error.message));
  const quiet = () =>
    page.waitForFunction((quietMs) => window.__editProbe?.isQuiet(quietMs), QUIET_MS, { timeout: SETTLE_LIMIT_MS, polling: 100 });
  await openFolderInApp(page, files, { baseUrl: base });
  await page.addInitScript(installEditProbe, { dayMs: DAY_MS, startedAt: Date.now(), paths: datedPathsOf(files), frameMs: FRAME_MS });
  await page.goto(`${base}/en/topology/?guides=off`, { waitUntil: 'load' });
  await waitForAppScreen(page);
  await page.locator('canvas').first().waitFor({ state: 'attached' });
  await page.waitForFunction(() => window.__editProbe.read().drawn > 0, null, { timeout: SETTLE_LIMIT_MS });
  await quiet();

  const save = async (kind, run) => {
    const { path: file, text } = editOf(files, kind, run);
    await page.evaluate(([root, at, body]) => window.__editProbe.save(root, at, body), [DESKTOP_VAULT_ROOT, file, text]);
    await quiet();
    return page.evaluate(() => window.__editProbe.read());
  };
  const samples = Object.fromEntries(options.edits.map((edit) => [edit, []]));
  // Run 0 warms the page and is not counted. An `add` always has its `delete`, counted or not.
  for (let run = 0; run <= options.runs; run += 1) {
    for (const edit of EDIT_KINDS) {
      const pairNeeded = edit === 'add' || edit === 'delete' ? options.edits.some((kind) => kind === 'add' || kind === 'delete') : false;
      if (!options.edits.includes(edit) && !pairNeeded) continue;
      const sample = await save(edit, run);
      if (run > 0 && options.edits.includes(edit)) samples[edit].push(sample);
    }
    process.stderr.write(`[perf:edit] ${build}, ${fileCount} files: run ${run} of ${options.runs}\n`);
  }
  await context.close();
  if (faults.length > 0) throw new Error(`the page failed while it was measured: ${[...new Set(faults)].join('; ')}`);
  return options.edits.map((edit) => ({ build, files: fileCount, edit, figures: summarizeSamples(samples[edit]), samples: samples[edit] }));
}

function runOrExit(command, args, env = process.env) {
  const { status } = spawnSync(command, args, { cwd: ROOT, env, stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
}

const callerCwd = process.env.INIT_CWD ?? process.cwd();
const builds = [];
if (options.before) {
  const folder = path.resolve(callerCwd, options.before);
  if (!existsSync(path.join(folder, 'index.html'))) throw new Error(`--before=${options.before}: no built app folder (no index.html)`);
  builds.push({ name: 'before', folder });
}
runOrExit('pnpm', ['build:unless-built']);
builds.push({ name: options.before ? 'after' : 'now', folder: APP_FOLDER });

const loadBefore = loadavg()[0];
const results = [];
// Headless, always: this tool must never put a window on the screen of the person using the machine.
const browser = await chromium.launch({ headless: true });
try {
  for (const { name, folder } of builds) {
    const { base, stop } = await serveApp(folder);
    for (const files of options.files) results.push(...(await measure(browser, name, base, files)));
    stop();
  }
} finally {
  await browser.close();
}

console.log(`\nOne saved file, median of ${options.runs} (least-most), shape \`${options.shape}\`, headless Chromium.`);
console.log(`Load average ${loadBefore.toFixed(1)} before and ${loadavg()[0].toFixed(1)} after, on ${cpus().length} cores; times need a load well below that.\n`);
console.log(editTable(results));
if (options.trace) {
  for (const { build, files, edit, samples } of results) console.log(`\nLast ${edit}, ${build}, ${files} files:\n${traceLines(samples.at(-1))}`);
}
if (options.out) writeFileSync(path.resolve(callerCwd, options.out), JSON.stringify(results, null, 2));

if (options.all) {
  console.log('\nEach step of a save by itself, in Node:\n');
  runOrExit('pnpm', ['exec', 'vitest', 'run', '--project=perf', 'one-file-edit.perf.test.ts'], { ...process.env, EDIT_FILES: options.files.join(',') });
  console.log('\nThe Flat layout in Rust, from nothing and with its own positions pinned:\n');
  runOrExit('cargo', ['run', '--release', '--quiet', '--manifest-path', 'src-tauri/Cargo.toml', '-p', 'map-layout', '--example', 'layout_timing', '--', 'synth-20000', String(options.runs), '6', 'repin']);
}
