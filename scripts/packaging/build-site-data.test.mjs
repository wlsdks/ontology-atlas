import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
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
import { restoreSiteData, siteDataKey, siteDataStore, storeSiteData } from './site-data-store.mjs';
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

test("a crate only a crate's own tests name is no build input, and one the program links too is", () => {
  plant('src-tauri/crates/test-settings/Cargo.toml');
  plant('src-tauri/crates/test-settings/src/lib.rs');
  const manifest = (text) => plant('src-tauri/crates/map-layout/Cargo.toml', text);
  const named = () => siteDataBuildInputs(root).some((file) => file.includes('test-settings'));
  const digestMoves = () => {
    plant('src-tauri/crates/test-settings/src/lib.rs', 'one');
    const before = siteDataInputsDigest(root);
    plant('src-tauri/crates/test-settings/src/lib.rs', 'two');
    return siteDataInputsDigest(root) !== before;
  };
  const dependency = 'test-settings = { path = "../test-settings" }';
  for (const tests of ['[dev-dependencies]', "[target.'cfg(unix)'.dev-dependencies]"]) {
    manifest(`${tests}\n${dependency}\n`);
    assert.deepEqual([named(), digestMoves()], [false, false], tests);
    manifest(`${tests}\ntempfile = "3"\n\n[dependencies]\n${dependency}\n`);
    assert.deepEqual([named(), digestMoves()], [true, true], `${tests}, then [dependencies]`);
    manifest(`[dependencies]\n${dependency}\n\n${tests}\n${dependency}\n`);
    assert.equal(named(), true, `[dependencies] and ${tests}`);
  }
  manifest('[dev-dependencies.test-settings]\npath = "../test-settings"\n');
  assert.equal(named(), false);
  manifest('[target.\'cfg(unix)\'.dependencies.test-settings]\npath = "../test-settings"\n');
  assert.equal(named(), true);
});

test('a missing program is refused with the build command', () => {
  const refusal = siteDataRefusal(root, 'darwin');
  assert.match(refusal, /is not built/);
  assert.ok(refusal.includes(SITE_DATA_BUILD_COMMAND), refusal);
});

test('a program older than one of its sources is refused naming that source and the build command', () => {
  for (const file of siteDataBuildInputs(root)) dated(file, 1_000);
  const program = plant('src-tauri/target/debug/site-data');
  dated(program, 2_000);
  assert.equal(siteDataRefusal(root, 'darwin'), null);

  dated(path.join(root, 'src-tauri/crates/map-layout/src/wire/mod.rs'), 3_000);
  const refusal = siteDataRefusal(root, 'darwin');
  assert.match(refusal, /older than src-tauri[/\\]crates[/\\]map-layout[/\\]src[/\\]wire[/\\]mod\.rs/);
  assert.ok(refusal.includes(SITE_DATA_BUILD_COMMAND), refusal);
});

test('a newer test file, example or note does not make the program stale', () => {
  for (const file of siteDataBuildInputs(root)) dated(file, 1_000);
  dated(plant('src-tauri/target/debug/site-data'), 2_000);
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
  const refresh = (code, env = {}) => refreshSiteData(root, { build: (at) => { builds.push(at); return code; }, restore: () => 'miss', env, say: () => {} });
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

const compiler = () => 'rustc 1.100.0\nhost: test\n';
const keyOf = (at, env = {}) => siteDataKey(at, { env, rustc: compiler });

test('the store key moves with a source, the compiler and a Rust flag, and not with a test, the job count or another crate', () => {
  const key = keyOf(root);
  assert.match(key, /^[0-9a-f]{64}$/);
  plant('src-tauri/crates/site-data/tests/program.rs', 'changed');
  plant('src-tauri/crates/mcp-server/src/main.rs', 'changed');
  dated(path.join(root, 'src-tauri/crates/site-data/src/main.rs'), 1_000);
  assert.equal(keyOf(root, { CARGO_BUILD_JOBS: '6', HOME: '/elsewhere' }), key);
  assert.notEqual(keyOf(root, { RUSTFLAGS: '-C debuginfo=2' }), key);
  assert.notEqual(siteDataKey(root, { env: {}, rustc: () => 'rustc 1.100.1\nhost: test\n' }), key);
  plant('src-tauri/crates/map-layout/src/wire/mod.rs', 'pub fn changed() {}');
  assert.notEqual(keyOf(root), key, 'a crate the program names by path');
  assert.equal(siteDataKey(root, { env: {}, rustc: () => null }), null);
});

test('a worktree with the same sources takes the stored program, current against its sources; a bad one is a miss', (t) => {
  const store = mkdtempSync(path.join(tmpdir(), 'site-data-store-'));
  t.after(() => rmSync(store, { recursive: true, force: true }));
  const key = keyOf(root);
  plant(path.relative(root, siteDataProgramPath(root)), 'built program');
  assert.ok(storeSiteData(root, key, store));

  rmSync(siteDataProgramPath(root));
  dated(path.join(store, key), 1_000);
  for (const file of siteDataBuildInputs(root)) dated(file, Date.now() / 1000 - 60);
  assert.equal(restoreSiteData(root, { env: {}, store, key }), 'restored');
  assert.equal(readFileSync(siteDataProgramPath(root), 'utf8'), 'built program');
  assert.equal(siteDataRefusal(root), null, 'written now, so its callers accept it');
  assert.ok(statSync(path.join(store, key)).mtimeMs > 1_000_000, 'a taken program counts as recently used');

  rmSync(siteDataProgramPath(root));
  const flagged = keyOf(root, { RUSTFLAGS: '-C debuginfo=2' });
  assert.equal(restoreSiteData(root, { env: {}, store, key: flagged }), 'miss');
  writeFileSync(path.join(store, key), 'built progrXm');
  assert.equal(restoreSiteData(root, { env: {}, store, key }), 'miss', 'the checksum catches a changed byte');
  assert.equal(siteDataStore(root, { CI: 'true' }), null);
  assert.equal(siteDataStore(root, { OATLAS_SITE_DATA_STORE: '0' }), null);
  assert.equal(restoreSiteData(root, { env: { CI: 'true' } }), 'miss');
});

test('a test run places a stored program for a missing or stale one and builds only when none is stored', async () => {
  const builds = [];
  const restored = [];
  const refresh = (stored, asked = true) => refreshSiteData(root, {
    isAsked: () => asked,
    build: (at) => { builds.push(at); return 0; },
    restore: (at) => { restored.push(at); return stored ? 'restored' : 'miss'; },
    env: {},
    say: () => {},
  });
  assert.equal(await refresh(true), true, 'missing, stored');
  assert.equal(await refresh(false), true, 'missing, none stored: left alone');
  for (const file of siteDataBuildInputs(root)) dated(file, 1_000);
  dated(plant(path.relative(root, siteDataProgramPath(root))), 500);
  assert.equal(await refresh(true), true, 'stale, stored');
  assert.deepEqual(builds, []);
  assert.equal(await refresh(false, false), true, 'stale, none stored, asked by no test');
  assert.deepEqual(builds, []);
  assert.equal(await refresh(false), true, 'stale, none stored');
  assert.deepEqual(builds, [root]);
  assert.equal(restored.length, 5);
});
