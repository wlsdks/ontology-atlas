/**
 * What `pnpm checks:changed` runs on this computer of the checks a change maps to. What is left out
 * here runs in the pull request's own CI, whose plan reads the same mapping whole
 * (`classify-change.mjs`), so this file must never be asked from there. The app's Rust tests and those
 * of the platform crates are the exception: only main's whole run repeats them, after the merge.
 *
 * Two rows cover far more than the change, and GitHub repeats both (43 h of local steps, 2026-12-20 to
 * 24): every unit test an import chain reaches took 13.8 h, and every Rust crate 11.3 h. Here the
 * first becomes the tests nearest to each changed file, the second the crates and app modules it is in.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';

import { isAreaManifest } from '../area-crates.mjs';
import { CATALOGUE_CHECK_COMMAND, rustCrateTestRow } from '../check-rules/desktop.mjs';
import { readTestReach } from '../import-graph/test-reach.mjs';
import { rustReadersOf } from './rust-named-paths.mjs';

const VITEST_RUN = 'pnpm exec vitest run ';
const BRIDGE = 'pnpm test:desktop:bridge';
const CRATE_TESTS = /^pnpm rust:test(?: -p [a-z0-9_-]+)+$/;
const APP_PACKAGE = 'ontology-atlas';
const APP_SOURCE = 'src-tauri/src/';
const APP_MODULE = /^src-tauri\/src\/([a-z0-9_]+)(?:\/|\.rs$)/;
/** A module inside one of the app's: `git/document.rs` and everything under `git/document/`. */
const APP_PART = /^src-tauri\/src\/([a-z0-9_]+)\/(?!mod\.rs$)([a-z0-9_]+)(?:\/|\.rs$)/;
const CRATE_FOLDER = /^src-tauri\/crates\/([^/]+)\//;
/** The crate root declares modules and holds none of its own to name. */
const ROOT_MODULES = new Set(['lib', 'main']);
/** Code or a condition for macOS alone. No pull request tests it; main's whole run does, up to four hours after the merge. */
const MACOS_CODE = /\btarget_os\s*=\s*"macos"/;

/** The parts of the catalogue's check that a run with both of these does anyway (17 s of 25, 2026-12-25). */
const holdsCatalogueParts = (rows) => rows.some(({ command }) => command === 'pnpm test:contracts')
  && rows.some(({ command }) => /^cargo test .*--test structure_rules\b/.test(command));

/** `layout_tests.rs` is often the `tests` of `layout`, by `#[path]`, so a name with that ending asks for both. */
const testsOf = (module) => (module.endsWith('_tests') ? [`${module.slice(0, -'_tests'.length)}::`, `${module}::`] : [`${module}::`]);

const isUnitSweep = (row) => row.importGraph === true;

function rustSources(root, folder) {
  let entries;
  try { entries = readdirSync(join(root, folder), { withFileTypes: true }); } catch { return []; }
  return entries.flatMap((entry) => {
    const path = `${folder}/${entry.name}`;
    if (entry.isDirectory()) return rustSources(root, path);
    return entry.name.endsWith('.rs') ? [{ path, text: readFileSync(join(root, path), 'utf8') }] : [];
  });
}

function usesModule(module) {
  const used = new RegExp(`\\bcrate::(?:\\{[^}]*\\b)?${module}\\b`);
  return (source) => used.test(source);
}

/**
 * What `lib.rs` calls a crate that was a module of the app: `use granted_vault as vault;`, or its modules
 * where there were several: `use connected_code::{code_reader, harness_source};`. It may take several `use` lines.
 */
function namesInTheApp(root, folder) {
  let appRoot;
  try { appRoot = readFileSync(join(root, `${APP_SOURCE}lib.rs`), 'utf8'); } catch { return []; }
  const used = appRoot.matchAll(new RegExp(`^use (?:::)?${folder.replaceAll('-', '_')}(?: as |::)([^;]+);$`, 'gm'));
  return [...used].flatMap(([, names]) => names.match(/\w+/g));
}

/**
 * The app's modules that write the name of a crate cut from the app. Rule T24 leaves the crate itself to
 * the root, so they are tests of its part, as `work_screen_tests` of `work-screen`.
 */
function lendersOf(root, folder) {
  let manifest;
  try { manifest = readFileSync(join(root, 'src-tauri/crates', folder, 'Cargo.toml'), 'utf8'); } catch { return []; }
  if (!isAreaManifest(manifest)) return [];
  const named = new RegExp(`\\b${folder.replaceAll('-', '_')}::`);
  const modules = rustSources(root, APP_SOURCE.slice(0, -1)).filter(({ text }) => named.test(text)).map(({ path }) => APP_MODULE.exec(path)?.[1]);
  return [...new Set(modules)].filter((module) => module && !ROOT_MODULES.has(module));
}

function dependentCrates(root, folder) {
  const crates = 'src-tauri/crates';
  const packages = [];
  for (const entry of readdirSync(join(root, crates), { withFileTypes: true })) {
    let manifest;
    try { manifest = readFileSync(join(root, crates, entry.name, 'Cargo.toml'), 'utf8'); } catch { continue; }
    if (manifest.includes(`path = "../${folder}"`)) packages.push(/^name\s*=\s*"([^"]+)"/m.exec(manifest)?.[1]);
  }
  return packages.filter(Boolean);
}

/**
 * The Rust tests to run here for `paths`: each crate the change is in, whole, and of the app, whose
 * 2,950 tests take minutes, the modules it is in or that have its crate's name. A changed file with macOS code also brings what
 * uses it directly: the parts of the app's modules that name its module or crate, and the crates built
 * on its crate. A part is a module inside a module: one file of `git` that names `vault` brings
 * `git::document`, not the tests of all of `git`, which take half of the app's time. A data file of a
 * crate, such as the MCP tool list, brings the app modules that compile it in and their direct users.
 * O(app source bytes) once.
 */
export function localRustRows(paths, { root = process.cwd(), readersOf = rustReadersOf } = {}) {
  const row = rustCrateTestRow(paths, { readManifest: (path) => readFileSync(join(root, path), 'utf8'), readersOf });
  if (!row) return [];
  const crates = new Set([...row.command.matchAll(/-p ([a-z0-9_-]+)/g)].map(([, name]) => name));
  const withApp = crates.delete(APP_PACKAGE);
  const modules = new Set();
  const parts = new Set();
  const users = [];
  const crateData = [];
  const lenders = new Map();
  for (const path of paths) {
    const module = APP_MODULE.exec(path)?.[1];
    if (module && !ROOT_MODULES.has(module)) modules.add(module);
    const folder = CRATE_FOLDER.exec(path)?.[1];
    if (folder && !lenders.has(folder)) lenders.set(folder, lendersOf(root, folder));
    for (const lender of lenders.get(folder) ?? []) modules.add(lender);
    if (!path.endsWith('.rs')) {
      // A file the app reads: the modules whose Rust names it.
      if (withApp && !path.startsWith('src-tauri/')) users.push((text) => text.includes(posix.basename(path)));
      if (CRATE_FOLDER.test(path) && posix.basename(path) !== 'Cargo.toml') crateData.push(path.slice('src-tauri/'.length));
      continue;
    }
    let text;
    try { text = readFileSync(join(root, path), 'utf8'); } catch { continue; }
    if (!MACOS_CODE.test(text)) continue;
    if (folder) {
      for (const name of dependentCrates(root, folder)) if (name !== APP_PACKAGE) crates.add(name);
      const used = new RegExp(`\\b${folder.replaceAll('-', '_')}::`);
      users.push((source) => used.test(source));
      users.push(...[...namesInTheApp(root, folder), ...lenders.get(folder)].map(usesModule));
    } else if (module && !ROOT_MODULES.has(module)) {
      users.push(usesModule(module));
    }
  }
  if (users.length > 0 || crateData.length > 0) {
    const sources = rustSources(root, APP_SOURCE.slice(0, -1));
    for (const { path, text } of sources) {
      const module = APP_MODULE.exec(path)?.[1];
      if (!module || ROOT_MODULES.has(module) || !crateData.some((data) => text.includes(data))) continue;
      modules.add(module);
      users.push(usesModule(module));
    }
    for (const { path, text } of sources) {
      const module = APP_MODULE.exec(path)?.[1];
      if (module && !ROOT_MODULES.has(module) && !modules.has(module) && users.some((uses) => uses(text))) parts.add(APP_PART.exec(path)?.slice(1).join('::') ?? module);
    }
  }
  const rows = [];
  if (crates.size > 0) {
    rows.push({ command: `pnpm rust:test ${[...crates].sort().map((name) => `-p ${name}`).join(' ')}`, reason: 'the tests of each Rust crate the change is in', paths: row.paths });
  }
  for (const part of parts) if (!part.includes('::') || !parts.has(part.split('::')[0])) modules.add(part);
  if (modules.size > 0) {
    rows.push({ command: `pnpm rust:test -p ${APP_PACKAGE} ${[...new Set([...modules].flatMap(testsOf))].sort().join(' ')}`, reason: 'the app\'s tests in the modules the change is in, with the parts that use its macOS code directly', paths: row.paths });
  }
  return rows;
}

/** The part of the bridge script that is no Rust run: the page's side of the native commands. */
function bridgePageTests(root) {
  const { scripts = {} } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  return (scripts['test:desktop:bridge'] ?? '').split(' && ').filter((part) => !part.includes('rust-test.mjs'));
}

/**
 * `suggestions` as this computer runs them, with `leftToCi` naming in words what it does not:
 * `[{ what, where }]`, and `leftToMain` what no pull request runs either. `commentOnlyPaths`
 * changed no behaviour, so they select no test; `known` is what comparing with the base told (`knownAgainst`).
 */
export function narrowToLocalRun(suggestions, { root = process.cwd(), reach = readTestReach(root), rustRows = localRustRows, commentOnlyPaths = [], known } = {}) {
  const { nearestTests, testsReaching } = known ? reach.forChange(known) : reach;
  const commentOnly = new Set(commentOnlyPaths);
  const changed = [...suggestions.paths, ...suggestions.deletedPaths].filter((path) => !commentOnly.has(path));
  const leftToCi = [];
  let leftToMain = null;
  let commands = suggestions.commands;

  const sweeps = commands.filter(isUnitSweep);
  if (sweeps.length > 0) {
    const named = new Set(commands.filter((row) => !isUnitSweep(row) && row.command.startsWith(VITEST_RUN))
      .flatMap((row) => row.command.slice(VITEST_RUN.length).split(' ')));
    const own = new Set(changed);
    const nearest = nearestTests(changed).filter((test) => !own.has(test) && !named.has(test));
    const further = testsReaching(changed).unit.filter((test) => !own.has(test)).length - nearest.length;
    const near = nearest.length === 0 ? [] : [{
      command: `${VITEST_RUN}${nearest.join(' ')}`,
      reason: 'the tests nearest to each changed file along its importers; every one keeps its own pass',
      paths: changed,
      eachFile: true,
    }];
    commands = commands.flatMap((row) => (row === sweeps[0] ? near : isUnitSweep(row) ? [] : [row]));
    if (further > 0) leftToCi.push({ what: `${further} unit test ${further === 1 ? 'file' : 'files'} further along the imports`, where: 'Checks, or main' });
  }

  // The mapping plans one row of Rust tests at most: the bridge stands in for the crates' own.
  const rust = commands.find((row) => row.command === BRIDGE || CRATE_TESTS.test(row.command));
  if (rust) {
    const page = rust.command === BRIDGE ? bridgePageTests(root).map((command) => ({ ...rust, command })) : [];
    const here = [...page, ...rustRows(changed, { root })];
    commands = commands.flatMap((row) => (row === rust ? here : [row]));
    leftToCi.push({ what: 'the Rust tests of the portable crates that use a changed one', where: 'Rust Checks' });
    leftToMain = 'the Rust tests of other app modules and of the other crates that use a changed one';
  }
  if (holdsCatalogueParts(commands)) {
    commands = commands.map((row) => (row.command === CATALOGUE_CHECK_COMMAND ? { ...row, command: `${CATALOGUE_CHECK_COMMAND} -- --own` } : row));
  }
  return { ...suggestions, commands, leftToCi, leftToMain };
}
