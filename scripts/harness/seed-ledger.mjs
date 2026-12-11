#!/usr/bin/env node
/**
 * Seeds Harness Improve's store for one repository with a synthetic ledger, so the installed app
 * shows a kept change being judged without four weeks of real sessions
 * (`docs/specs/2026-11-27-harness-self-improvement.md`, acceptance criterion 1).
 *
 * Every number under a key `atMs` or ending in `AtMs` moves by the same whole number of days, so
 * the fixture's latest moment lands within the last day and day boundaries stay day boundaries.
 * The store lives at `<app data>/harness-improve/<SHA-256 of the repository's real path>/`, the
 * folder the app's runtime reads; a fixture that is one ledger is written as `ledger.json`, one
 * whose keys are all file names (`ledger.json`, `findings.json`, ...) as those files.
 */
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const USAGE =
  'Usage: pnpm harness:seed-ledger -- --repo=<repository folder> [--fixture=<json>] [--app-data=<folder>] [--now=<ms>] [--replace]';

export const DEFAULT_FIXTURE = 'tests/fixtures/harness-improve-ledger/four-weeks.json';
export const APP_IDENTIFIER = 'dev.jinan.ontology-atlas';
export const DAY_MS = 24 * 60 * 60 * 1000;

const DIRECTORY_MODE = 0o700;
const FILE_MODE = 0o600;

export function parseArgs(argv) {
  const options = { repo: '', fixture: DEFAULT_FIXTURE, appData: '', now: null, replace: false };
  for (const arg of argv) {
    if (arg === '--') continue;
    if (arg === '--replace') options.replace = true;
    else if (arg.startsWith('--repo=')) options.repo = arg.slice('--repo='.length);
    else if (arg.startsWith('--fixture=')) options.fixture = arg.slice('--fixture='.length);
    else if (arg.startsWith('--app-data=')) options.appData = arg.slice('--app-data='.length);
    else if (arg.startsWith('--now=')) {
      const now = Number(arg.slice('--now='.length));
      if (!Number.isSafeInteger(now) || now <= 0) throw new Error('--now takes milliseconds since 1970');
      options.now = now;
    } else throw new Error(`unknown option ${arg}`);
  }
  if (!options.repo) throw new Error('--repo is required');
  return options;
}

/** Whether a key holds a moment the seed moves: `atMs` itself, or a name ending in `AtMs`. */
export function isMomentKey(key) {
  return key === 'atMs' || key.endsWith('AtMs');
}

/** Every moment in the fixture, at any depth. */
export function moments(value) {
  if (Array.isArray(value)) return value.flatMap(moments);
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, inner]) =>
    isMomentKey(key) && typeof inner === 'number' ? [inner] : moments(inner),
  );
}

/**
 * The whole days that bring the latest moment to at most `now`: a seeded ledger never lies in the
 * future, and a day's start stays a day's start.
 */
export function shiftFor(fixture, now) {
  const all = moments(fixture);
  if (all.length === 0) throw new Error('the fixture holds no atMs or *AtMs moment to move');
  return Math.floor((now - Math.max(...all)) / DAY_MS) * DAY_MS;
}

/** A copy with every moment moved by `shiftMs`; `null` and other values stay as they are. */
export function shiftMoments(value, shiftMs) {
  if (Array.isArray(value)) return value.map((item) => shiftMoments(item, shiftMs));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [
      key,
      isMomentKey(key) && typeof inner === 'number' ? inner + shiftMs : shiftMoments(inner, shiftMs),
    ]),
  );
}

/** The files to write: a fixture keyed by file names is those files, anything else is the ledger. */
export function storeFiles(fixture) {
  const keys = fixture !== null && typeof fixture === 'object' && !Array.isArray(fixture) ? Object.keys(fixture) : [];
  if (keys.length > 0 && keys.every((key) => /^[a-z][a-z0-9-]*\.json$/.test(key))) return { ...fixture };
  return { 'ledger.json': fixture };
}

/** The store folder's name: SHA-256 of the repository's real path, lower hex. */
export function repoKey(realPath) {
  return createHash('sha256').update(realPath, 'utf8').digest('hex');
}

/** The app's data folder on macOS, where Tauri's `app_data_dir` points. */
export function defaultAppData(home = homedir()) {
  return join(home, 'Library', 'Application Support', APP_IDENTIFIER);
}

/** Writes the shifted fixture; returns where it went and how far it moved. */
export function seedLedger({ repo, fixture, appData, now, replace }) {
  const realRepo = realpathSync(resolve(repo));
  const data = JSON.parse(readFileSync(resolve(fixture), 'utf8'));
  const shiftMs = shiftFor(data, now);
  const files = storeFiles(shiftMoments(data, shiftMs));
  const store = join(appData, 'harness-improve', repoKey(realRepo));
  const present = Object.keys(files).filter((name) => existsSync(join(store, name)));
  if (present.length > 0 && !replace) {
    throw new Error(`${store} already holds ${present.join(', ')}; pass --replace to overwrite this repository's history`);
  }
  for (const folder of [join(appData, 'harness-improve'), store]) {
    mkdirSync(folder, { recursive: true, mode: DIRECTORY_MODE });
    chmodSync(folder, DIRECTORY_MODE);
  }
  for (const [name, content] of Object.entries(files)) {
    const path = join(store, name);
    writeFileSync(path, `${JSON.stringify(content, null, 2)}\n`, { mode: FILE_MODE });
    chmodSync(path, FILE_MODE);
  }
  return { store, files: Object.keys(files), shiftMs, realRepo };
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`${error.message}\n${USAGE}`);
    process.exit(2);
  }
  const result = seedLedger({
    repo: options.repo,
    fixture: options.fixture,
    appData: options.appData || defaultAppData(),
    now: options.now ?? Date.now(),
    replace: options.replace,
  });
  console.log(`Seeded ${result.files.join(', ')} for ${result.realRepo}`);
  console.log(`  into ${result.store}`);
  console.log(`  moments moved by ${result.shiftMs / DAY_MS} days; press Check now in Improve to judge`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
