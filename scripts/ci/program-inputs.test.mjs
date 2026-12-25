import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { lockedPackages, lockReachesProgram, programDigest, unnamedReads, workspaceManifest } from '../lib/packaging/program-inputs.mjs';
import { siteDataBuildInputs, siteDataInputsDigest, siteDataProgramPath } from '../packaging/build-site-data.mjs';
import { inputsRefusal, PROGRAMS, recordInputs } from './program-inputs.mjs';

const CLI = fileURLToPath(new URL('./program-inputs.mjs', import.meta.url));
const MANIFEST = `[package]
name = "app"
version = "1.0.0"
edition.workspace = true

[workspace]
members = ["crates/site-data"]

[target.'cfg(windows)'.dependencies]
windows = "1"

[dependencies]
tray = "1"

[profile.local]
lto = false
`;
const LOCK = `version = 4

[[package]]
name = "app"
version = "1.0.0"
dependencies = [
 "site-data",
 "tray",
]

[[package]]
name = "serde"
version = "1.0.0"

[[package]]
name = "serde"
version = "2.0.0"

[[package]]
name = "site-data"
version = "0.1.0"
dependencies = [
 "serde 2.0.0",
]

[[package]]
name = "tray"
version = "1.0.0"
dependencies = [
 "serde 1.0.0",
]
`;

let root;
const file = (relative) => path.join(root, relative);
function plant(relative, text) {
  mkdirSync(path.dirname(file(relative)), { recursive: true });
  writeFileSync(file(relative), text);
}
function edit(relative, from, to) {
  const text = readFileSync(file(relative), 'utf8');
  assert.ok(text.includes(from), `${relative} has no ${from}`);
  writeFileSync(file(relative), text.replace(from, to));
}
/** A finished build: the program, and the list of what Cargo read for it. */
function plantBuild(reads = ['src-tauri/crates/site-data/src/main.rs']) {
  const program = siteDataProgramPath(root);
  plant(path.relative(root, program), 'built program');
  plant('src-tauri/target/debug/site-data.d', `${program}: ${reads.map((read) => file(read).replaceAll(' ', '\\ ')).join(' ')}\n`);
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'program inputs-')));
  plant('src-tauri/Cargo.toml', MANIFEST);
  plant('src-tauri/Cargo.lock', LOCK);
  plant('src-tauri/crates/site-data/Cargo.toml', '[package]\nname = "site-data"\n');
  plant('src-tauri/crates/site-data/src/main.rs', 'fn main() {}');
  plant('src-tauri/crates/tray/src/lib.rs', '');
  plant('rust-toolchain.toml', 'channel = "1"');
  plant('.cargo/config.toml', '[env]');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test("the digest stays when only the app's version, dependencies or locked packages change", () => {
  const before = siteDataInputsDigest(root);
  edit('src-tauri/Cargo.toml', 'version = "1.0.0"', 'version = "1.0.1"');
  edit('src-tauri/Cargo.toml', 'tray = "1"', 'tray = "2"\nmenu = "1"');
  edit('src-tauri/Cargo.toml', 'windows = "1"', 'windows = "2"');
  edit('src-tauri/Cargo.lock', 'name = "app"\nversion = "1.0.0"', 'name = "app"\nversion = "1.0.1"');
  edit('src-tauri/Cargo.lock', 'name = "tray"\nversion = "1.0.0"', 'name = "tray"\nversion = "2.0.0"');
  edit('src-tauri/Cargo.lock', 'name = "serde"\nversion = "1.0.0"', 'name = "serde"\nversion = "1.0.9"');
  edit('src-tauri/Cargo.lock', ' "serde 1.0.0"', ' "serde 1.0.9"');
  plant('src-tauri/crates/tray/src/lib.rs', 'pub fn changed() {}');
  assert.equal(siteDataInputsDigest(root), before);
});

for (const [what, relative, from, to] of [
  ['a source', 'src-tauri/crates/site-data/src/main.rs', '{}', '{ run() }'],
  ['a locked package the program links', 'src-tauri/Cargo.lock', 'name = "serde"\nversion = "2.0.0"', 'name = "serde"\nversion = "2.0.0"\nchecksum = "0"'],
  ['a build profile', 'src-tauri/Cargo.toml', 'lto = false', 'lto = true'],
  ['a table it does not know', 'src-tauri/Cargo.toml', '[profile.local]', '[patch.crates-io]\nserde = { path = "x" }\n\n[profile.local]'],
  ["the app's edition, which picks how features are resolved", 'src-tauri/Cargo.toml', 'edition.workspace = true', 'edition = "2018"'],
  ['the compiler', 'rust-toolchain.toml', '1', '2'],
  ['a Cargo setting', '.cargo/config.toml', '[env]', '[build]\nrustflags = []'],
]) {
  test(`the digest moves with ${what}`, () => {
    const before = siteDataInputsDigest(root);
    edit(relative, from, to);
    assert.notEqual(siteDataInputsDigest(root), before);
  });
}

for (const [older, newer] of [['rust-toolchain', 'rust-toolchain.toml'], ['.cargo/config', '.cargo/config.toml']]) {
  test(`the digest moves with ${older}, which wins over ${newer}`, () => {
    const before = siteDataInputsDigest(root);
    plant(older, 'one');
    const added = siteDataInputsDigest(root);
    assert.notEqual(added, before);
    plant(older, 'two');
    assert.notEqual(siteDataInputsDigest(root), added);
  });
}

test('the digest moves with the Rust flags of the environment, and not with how many crates build at once', () => {
  const digest = (env) => programDigest(root, { crate: 'site-data', files: siteDataBuildInputs(root), env });
  const digests = [{}, { RUSTFLAGS: '-C debuginfo=0' }, { CARGO_PROFILE_RELEASE_LTO: 'false' }, { CARGO_PROFILE_RELEASE_LTO: 'true' }].map(digest);
  assert.equal(new Set(digests).size, digests.length);
  assert.equal(digest({ CARGO_BUILD_JOBS: '4', PATH: '/bin' }), digests[0]);
});

test('a build script beside the inputs is part of the digest', () => {
  plant('build.mjs', 'one');
  const digest = () => programDigest(root, { crate: 'site-data', files: siteDataBuildInputs(root), scripts: [file('build.mjs')] });
  const before = digest();
  plant('build.mjs', 'two');
  assert.notEqual(digest(), before);
});

test('a lock file that does not say what the program links is taken whole', () => {
  assert.equal(lockedPackages(LOCK, 'unknown'), LOCK);
  const broken = LOCK.replace('name = "serde"\nversion = "2.0.0"', 'name = "serde"\nversion = "3.0.0"');
  assert.equal(lockedPackages(broken, 'site-data'), broken);
  assert.ok(!lockedPackages(LOCK, 'site-data').includes('tray'));
});

test("the workspace manifest keeps every table but the app's own", () => {
  const kept = workspaceManifest(MANIFEST);
  for (const text of ['members = ["crates/site-data"]', '[profile.local]', 'lto = false', 'edition.workspace = true']) assert.ok(kept.includes(text), text);
  for (const text of ['name = "app"', 'tray', 'windows']) assert.ok(!kept.includes(text), text);
});

test('a development profile is left out while no profile inherits it, and every other profile stays', () => {
  const development = '\n[profile.dev]\nopt-level = 1\n\n[profile.dev.package.sha2]\nopt-level = 3\n\n[profile.dev.build-override]\ndebug = 0\n\n[profile.test]\ndebug = 2\n';
  const release = '\n[profile.release.build-override]\nopt-level = 2\n\n[profile.devices]\nstrip = true\n';
  assert.equal(workspaceManifest(`${MANIFEST}${development}${release}`), workspaceManifest(`${MANIFEST}${release}`));
  for (const kept of ['opt-level = 2', 'strip = true']) assert.ok(workspaceManifest(`${MANIFEST}${release}`).includes(kept), kept);
  for (const spelling of ['inherits = "dev"', '"inherits" = \'test\'', '[profile]\nlocal = { inherits = "dev" }', '[profile]\nlocal.inherits = "dev"']) {
    const inheriting = `${MANIFEST}${spelling}\n${development}`;
    for (const kept of ['opt-level = 1', 'opt-level = 3', 'debug = 0', 'debug = 2']) assert.ok(workspaceManifest(inheriting).includes(kept), `${spelling}: ${kept}`);
  }
});

test('a changed development profile renames the program built with it, and neither one built with `local`', () => {
  plant('src-tauri/crates/mcp-server/Cargo.toml', '[package]\nname = "mcp-server"\n');
  for (const script of ['scripts/packaging/rust-mcp-program.mjs', 'scripts/lib/packaging/mcp-binary.mjs']) plant(script, '');
  const digests = () => ['site-data', 'site-data-beside-mcp', 'mcp-server'].map((program) => PROGRAMS[program].digest(root));
  for (const table of ['[profile.dev]\ndebug = 1\n', '[profile.dev.package.serde]\nopt-level = 3\n', '[profile.test]\ndebug = 1\n']) {
    const before = digests();
    plant('src-tauri/Cargo.toml', `${readFileSync(file('src-tauri/Cargo.toml'), 'utf8')}\n${table}`);
    assert.deepEqual(digests().map((digest, at) => digest !== before[at]), [true, false, false], table);
  }
  const before = digests();
  edit('src-tauri/Cargo.toml', 'lto = false', 'lto = true');
  assert.deepEqual(digests().map((digest, at) => digest !== before[at]), [true, true, true]);
});

test('a program built beside the MCP program is never taken for the usual one, nor the other way round', () => {
  const names = ['site-data', 'site-data-beside-mcp'];
  assert.equal(PROGRAMS[names[0]].placed(root), PROGRAMS[names[1]].placed(root));
  assert.equal(new Set(names.map((name) => PROGRAMS[name].digest(root))).size, 2);
  assert.notEqual(siteDataInputsDigest(root, [], 'dev'), siteDataInputsDigest(root, [], 'local'), 'the profile alone tells them apart');
  plantBuild();
  mkdirSync(file('src-tauri/target/local'), { recursive: true });
  for (const suffix of ['', '.d']) copyFileSync(file(`src-tauri/target/debug/site-data${suffix}`), file(`src-tauri/target/local/site-data${suffix}`));
  for (const [name, other] of [names, names.toReversed()]) {
    recordInputs(root, name);
    assert.equal(inputsRefusal(root, name), null);
    assert.match(inputsRefusal(root, other), /was built from other sources/);
  }
});

test('what Cargo read and the digest leaves out is named, and nothing else is', () => {
  const dependencyList = `prog: ${[
    file('src-tauri/crates/site-data/src/main.rs'),
    file('src-tauri/crates/site-data/src'),
    file('src-tauri/target/local/build/generated.rs'),
    '/elsewhere/registry/lib.rs',
    file('templates/shape.md'),
    file('src-tauri/crates'),
  ].map((read) => read.replaceAll(' ', '\\ ')).join(' ')}\n\nother: x\n`;
  assert.deepEqual(unnamedReads(root, { dependencyList, files: siteDataBuildInputs(root) }), ['src-tauri/crates', 'templates/shape.md']);
});

test('a recorded program is handed on only while the checkout builds the same one', () => {
  assert.match(inputsRefusal(root, 'site-data'), /is missing/);
  plantBuild();
  assert.match(inputsRefusal(root, 'site-data'), /does not say what it was built from/);
  recordInputs(root, 'site-data');
  assert.equal(inputsRefusal(root, 'site-data'), null);
  edit('src-tauri/crates/site-data/src/main.rs', '{}', '{ run() }');
  assert.match(inputsRefusal(root, 'site-data'), /was built from other sources/);
});

test('a build that read a file the digest leaves out is not recorded, so it is never cached', () => {
  plantBuild(['src-tauri/crates/site-data/src/main.rs', 'templates/shape.md']);
  assert.throws(() => recordInputs(root, 'site-data'), /built from templates\/shape\.md, which its cache key leaves out/);
  assert.match(inputsRefusal(root, 'site-data'), /does not say what it was built from/);
});

/**
 * Cargo's message for a build script of `crate` that ran, with what it printed kept where Cargo keeps
 * it: `prints` null keeps nothing. The script declares the lock file unless `prints` says otherwise.
 */
function ran({ crate = 'open-folder', prints = `cargo::rerun-if-changed=${file('src-tauri/crates/open-folder/../../Cargo.lock')}`, kept = 'run/stdout', ...script } = {}) {
  const made = `src-tauri/target/local/build/${crate}/1`;
  if (prints !== null) plant(`${made}/${kept}`, `${prints}\n`);
  return JSON.stringify({ reason: 'build-script-executed', package_id: `path+${pathToFileURL(file(`src-tauri/crates/${crate}`))}#0.1.0`, env: [], cfgs: [], out_dir: file(`${made}/out`), ...script });
}
const PROGRAM_BYTES = Buffer.from('program with name-of-rows in it');
const lockReaches = (...scripts) => lockReachesProgram(root, { messages: scripts.join('\n'), bytes: PROGRAM_BYTES });

test('a build script may read the whole lock file only while the program holds nothing it made of it', () => {
  assert.equal(lockReaches(ran({ env: [['ROWS', 'another-name']] })), null);
  assert.match(lockReaches(ran({ env: [['ROWS', 'name-of-rows']] })), /open-folder#0\.1\.0 .* its ROWS is in the program/);
  assert.match(lockReaches(ran({ cfgs: ['fast'] })), /sets flags/);
  assert.match(lockReaches(ran({ package_id: 'registry+x#ring@1.0.0' })), /no build script of this checkout says it does/);
  plantBuild(['src-tauri/crates/site-data/src/main.rs', 'src-tauri/Cargo.lock']);
  const messages = (value) => () => ran({ env: [['ROWS', value]] });
  assert.throws(() => recordInputs(root, 'site-data', { messages: messages('built program') }), /ROWS is in the program/);
  recordInputs(root, 'site-data', { messages: messages('another-name') });
  assert.equal(inputsRefusal(root, 'site-data'), null);
});

test('a build script that never opens the lock file may give the program anything', () => {
  const reader = ran({ env: [['ROWS', 'another-name']] });
  const label = { crate: 'site-data', prints: 'cargo::rerun-if-changed=build.rs\ncargo::rustc-cfg=second', cfgs: ['second'], env: [['LABEL', 'name-of-rows']] };
  assert.equal(lockReaches(reader, ran(label)), null);
  assert.equal(lockReaches(reader, ran({ ...label, crate: 'older', kept: 'output' })), null);
  assert.match(lockReaches(ran(label)), /no build script of this checkout says it does/);
  // The same script is judged once it declares the file: from its crate, in Cargo's older form and place.
  const declares = { ...label, crate: 'tray', prints: 'cargo:rerun-if-changed=../../Cargo.lock', kept: 'output' };
  assert.match(lockReaches(reader, ran(declares)), /tray#0\.1\.0 .* its LABEL is in the program/);
});

test('a build script whose output Cargo keeps elsewhere counts as one that reads the lock file', () => {
  assert.match(lockReaches(ran({ crate: 'site-data', prints: null, cfgs: ['second'] })), /site-data#0\.1\.0 .* sets flags/);
});

test('the command ends a job with the reason, and prints the digest the job keys on', () => {
  const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { cwd: root, encoding: 'utf8' });
  const digest = run('digest', '--program=site-data');
  assert.equal(digest.status, 0, digest.stderr);
  assert.equal(digest.stdout.trim(), PROGRAMS['site-data'].digest(root));
  const besideMcp = run('digest', '--program=site-data-beside-mcp').stdout.trim();
  assert.notEqual(besideMcp, siteDataInputsDigest(root, [], 'local'), 'the script that builds it in CI is an input there');
  const missing = run('check', '--program=site-data');
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /^::error::.*site-data is missing$/m);
  plantBuild();
  assert.equal(run('record', '--program=site-data').status, 0);
  assert.equal(run('check', '--program=site-data').status, 0);
  plant('src-tauri/target/debug/site-data.inputs', `${'0'.repeat(64)}\n`);
  assert.equal(run('check', '--program=site-data').status, 1);
  assert.equal(run('check', '--program=other').status, 1);
  assert.equal(run('digest').status, 1);
});

test("each program's inputs hold the workspace manifest, the lock and its own crate in this repository", () => {
  const checkout = path.resolve(path.dirname(CLI), '..', '..');
  for (const [name, program] of Object.entries(PROGRAMS)) {
    const files = program.files(checkout).map((each) => path.relative(checkout, each).split(path.sep).join('/'));
    const crate = name.replace(/-beside-mcp$/, '');
    for (const input of ['src-tauri/Cargo.toml', 'src-tauri/Cargo.lock', `src-tauri/crates/${crate}/Cargo.toml`]) assert.ok(files.includes(input), `${name}: ${input}`);
    assert.match(program.digest(checkout), /^[0-9a-f]{64}$/);
  }
});
