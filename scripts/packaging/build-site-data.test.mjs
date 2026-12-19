import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

import {
  SITE_DATA_BUILD_COMMAND,
  siteDataBuildInputs,
  siteDataInputsDigest,
  siteDataProgramPath,
  siteDataRefusal,
} from './build-site-data.mjs';
import { refreshSiteData } from './site-data.global-setup.mjs';

let root;

function plant(relative, text = '') {
  const file = path.join(root, relative);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  return file;
}

function dated(file, seconds) {
  utimesSync(file, seconds, seconds);
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'site-data-build-'));
  plant('src-tauri/Cargo.toml');
  plant('src-tauri/Cargo.lock');
  plant('src-tauri/crates/site-data/Cargo.toml', 'map-layout = { path = "../map-layout" }\n');
  plant('src-tauri/crates/site-data/src/main.rs');
  plant('src-tauri/crates/site-data/tests/program.rs');
  plant('src-tauri/crates/site-data/README.md');
  plant('src-tauri/crates/map-layout/Cargo.toml');
  plant('src-tauri/crates/map-layout/src/wire/mod.rs');
  plant('src-tauri/crates/map-layout/examples/layout_timing.rs');
  plant('src-tauri/crates/mcp-server/src/main.rs');
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

test('the build inputs are the workspace manifest, the lock and the sources of the crates the program names by path', () => {
  const inputs = siteDataBuildInputs(root).map((file) => path.relative(root, file).split(path.sep).join('/'));
  assert.deepEqual(inputs.sort(), [
    'src-tauri/Cargo.lock',
    'src-tauri/Cargo.toml',
    'src-tauri/crates/map-layout/Cargo.toml',
    'src-tauri/crates/map-layout/src/wire/mod.rs',
    'src-tauri/crates/site-data/Cargo.toml',
    'src-tauri/crates/site-data/src/main.rs',
  ]);
});

test('a missing program is refused with the build command', () => {
  const refusal = siteDataRefusal(root, 'darwin');
  assert.match(refusal, /is not built/);
  assert.ok(refusal.includes(SITE_DATA_BUILD_COMMAND), refusal);
});

test('a program older than one of its sources is refused naming that source and the build command', () => {
  for (const file of siteDataBuildInputs(root)) dated(file, 1_000);
  const program = plant('src-tauri/target/release/site-data');
  dated(program, 2_000);
  assert.equal(siteDataRefusal(root, 'darwin'), null);

  dated(path.join(root, 'src-tauri/crates/map-layout/src/wire/mod.rs'), 3_000);
  const refusal = siteDataRefusal(root, 'darwin');
  assert.match(refusal, /older than src-tauri[/\\]crates[/\\]map-layout[/\\]src[/\\]wire[/\\]mod\.rs/);
  assert.ok(refusal.includes(SITE_DATA_BUILD_COMMAND), refusal);
});

test('a newer test file, example or note does not make the program stale', () => {
  for (const file of siteDataBuildInputs(root)) dated(file, 1_000);
  dated(plant('src-tauri/target/release/site-data'), 2_000);
  for (const relative of [
    'src-tauri/crates/site-data/tests/program.rs',
    'src-tauri/crates/site-data/README.md',
    'src-tauri/crates/map-layout/examples/layout_timing.rs',
    'src-tauri/crates/mcp-server/src/main.rs',
  ]) {
    dated(path.join(root, relative), 3_000);
  }
  assert.equal(siteDataRefusal(root, 'darwin'), null);
});

test('the digest moves with a source, a renamed source and the toolchain, and not with a test or a file time', () => {
  plant('rust-toolchain.toml', 'channel = "1"');
  const source = plant('src-tauri/crates/map-layout/src/wire/mod.rs', 'one');
  const before = siteDataInputsDigest(root);
  dated(source, 1_000);
  plant('src-tauri/crates/site-data/tests/program.rs', 'changed');
  assert.equal(siteDataInputsDigest(root), before);

  plant('src-tauri/crates/map-layout/src/wire/mod.rs', 'two');
  const edited = siteDataInputsDigest(root);
  assert.notEqual(edited, before);
  plant('src-tauri/crates/map-layout/src/wire/mod.rs', 'one');
  assert.equal(siteDataInputsDigest(root), before);

  renameSync(source, path.join(path.dirname(source), 'codec.rs'));
  assert.notEqual(siteDataInputsDigest(root), before);
  renameSync(path.join(path.dirname(source), 'codec.rs'), source);
  plant('rust-toolchain.toml', 'channel = "2"');
  assert.notEqual(siteDataInputsDigest(root), before);
});

test('the program on Windows carries the exe extension', () => {
  assert.equal(path.basename(siteDataProgramPath(root, 'win32')), 'site-data.exe');
  assert.equal(path.basename(siteDataProgramPath(root, 'linux')), 'site-data');
});

test('a test run rebuilds a stale program once, and leaves a current, a missing and a CI one alone', async () => {
  const builds = [];
  const refresh = (code, env = {}) => refreshSiteData(root, { build: (at) => { builds.push(at); return code; }, env, say: () => {} });
  assert.equal(await refresh(0), true);
  for (const file of siteDataBuildInputs(root)) dated(file, 1_000);
  const program = plant(path.relative(root, siteDataProgramPath(root)));
  assert.equal(await refresh(0), true);
  assert.deepEqual(builds, []);

  dated(program, 500);
  assert.equal(await refresh(0, { CI: 'true' }), true);
  assert.deepEqual(builds, []);
  assert.equal(await refresh(0), true);
  assert.equal(await refresh(1), false);
  assert.deepEqual(builds, [root, root]);
});
