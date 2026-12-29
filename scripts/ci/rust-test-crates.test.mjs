import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { areaCrates } from '../lib/area-crates.mjs';
import { cratesOfSet, isPortableCrate, needsInstalledDependencies, rustTestCrates, workspaceMembers } from './rust-test-crates.mjs';

function crate(files) {
  const directory = mkdtempSync(path.join(tmpdir(), 'rust-test-crates-'));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(directory, name)), { recursive: true });
    writeFileSync(path.join(directory, name), text);
  }
  return directory;
}

test('a crate is portable only while no file branches on the OS and its sources reach no file system or process', (t) => {
  const cases = [
    [{ 'src/lib.rs': 'pub fn add(a: u8, b: u8) -> u8 { a + b }' }, true],
    [{ 'src/lib.rs': 'pub fn f() {}', 'tests/plant.rs': 'use std::fs;\nfn plant() { fs::write("a", "b").unwrap(); }' }, true],
    [{ 'src/lib.rs': '#[cfg(windows)]\nfn f() {}' }, false],
    [{ 'src/lib.rs': '#[cfg(not(unix))]\nfn f() {}' }, false],
    [{ 'src/lib.rs': 'fn f() -> bool { cfg!(target_os = "macos") }' }, false],
    [{ 'src/a/b.rs': '#[cfg(all(test, target_family = "unix"))]\nmod t {}' }, false],
    [{ 'src/lib.rs': 'fn f() {}', 'tests/modes.rs': 'use std::os::unix::fs::PermissionsExt;' }, false],
    [{ 'src/lib.rs': '#[cfg_attr(not(unix), allow(unused))]\nfn f() {}' }, false],
    [{ 'src/lib.rs': 'use std::fs::File;' }, false],
    [{ 'src/lib.rs': 'use std::{io, process::Command};' }, false],
    [{ 'src/lib.rs': 'fn f() { std::process::exit(0) }' }, false],
  ];
  for (const [files, portable] of cases) {
    const directory = crate(files);
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    assert.equal(isPortableCrate(directory), portable, JSON.stringify(files));
  }
});

test('a crate that builds Tauri, itself or through a crate beside it, is not portable', (t) => {
  const workspace = crate({
    'pool/Cargo.toml': '[dependencies]\ntauri = { version = "2", default-features = false }',
    'pool/src/lib.rs': 'pub fn f() {}',
    'above/Cargo.toml': '[dependencies]\npool = { path = "../pool" }',
    'above/src/lib.rs': 'pub fn f() {}',
    'plain/Cargo.toml': '[dependencies]\nserde = "1"',
    'plain/src/lib.rs': 'pub fn f() {}',
  });
  t.after(() => rmSync(workspace, { recursive: true, force: true }));
  const portable = (name) => isPortableCrate(path.join(workspace, name));
  assert.deepEqual([portable('pool'), portable('above'), portable('plain')], [false, false, true]);
});

test('a crate needs the installed dependencies only when it reads the checkout node_modules', (t) => {
  const cases = [
    [{ 'src/lib.rs': 'pub fn f() {}' }, false],
    [{ 'src/lib.rs': 'const IGNORED: &str = "node_modules";' }, false],
    [{ 'tests/walk.rs': 'fn t() { plant(root, "node_modules/pkg/README.md"); }' }, false],
    [{ 'tests/font.rs': 'const FONT: &str = "../../../node_modules/pretendard/x.ttf";' }, true],
    [{ 'src/lib.rs': 'const A: &str = "/../node_modules/a";' }, true],
  ];
  for (const [files, installed] of cases) {
    const directory = crate(files);
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    assert.equal(needsInstalledDependencies(directory), installed, JSON.stringify(files));
  }
});

test('every workspace crate lands in exactly one set and the app runs where it ships', () => {
  const workspace = path.join(process.cwd(), 'src-tauri');
  const { portable, platform, installed } = rustTestCrates(workspace);
  const members = workspaceMembers(readFileSync(path.join(workspace, 'Cargo.toml'), 'utf8'));
  const all = [...portable, ...platform, ...installed];
  assert.equal(platform[0], 'ontology-atlas');
  assert.equal(all.length, members.length + 1);
  assert.equal(new Set(all).size, members.length + 1);
  assert.ok(portable.length > 0, 'no crate runs on Linux');
  assert.ok(platform.includes('vault-index'), 'the index branches on the OS and must run on macOS and Windows');
});

test('a selection keeps only the crates it names, and all is every set', () => {
  const sets = { portable: ['map-layout'], platform: ['ontology-atlas', 'vault-index'], installed: ['site-data'] };
  assert.deepEqual(cratesOfSet(sets, 'platform'), ['ontology-atlas', 'vault-index']);
  assert.deepEqual(cratesOfSet(sets, 'all'), ['ontology-atlas', 'vault-index', 'map-layout', 'site-data']);
  assert.deepEqual(cratesOfSet(sets, 'platform', 'vault-index map-layout'), ['vault-index']);
  assert.deepEqual(cratesOfSet(sets, 'all', ' site-data  map-layout '), ['map-layout', 'site-data']);
  assert.deepEqual(cratesOfSet(sets, 'portable', ''), [], 'an empty selection selects nothing');
  assert.throws(() => cratesOfSet(sets, 'other'));
});

/** Each job of a workflow file, by its id. */
function workflowJobs(workflow) {
  const jobs = new Map();
  const starts = [...workflow.matchAll(/^ {2}([A-Za-z][\w-]*):\n/gm)];
  starts.forEach((match, index) => {
    jobs.set(match[1], workflow.slice(match.index, starts[index + 1]?.index ?? workflow.length));
  });
  return jobs;
}

test('the installed crates run only in a job that installs the JavaScript dependencies first', () => {
  const workflow = readFileSync(path.join(process.cwd(), '.github', 'workflows', 'windows-beta-check.yml'), 'utf8');
  const runners = [...workflowJobs(workflow)].filter(([, job]) => job.includes('rust-test-crates.mjs --set=installed'));
  assert.ok(runners.length > 0, 'no job tests the installed crates');
  for (const [name, job] of runners) {
    const install = job.indexOf('run: pnpm install --frozen-lockfile');
    assert.ok(install > -1, `${name} tests the installed crates without pnpm install`);
    assert.ok(install < job.indexOf('--set=installed'), `${name} installs after testing the installed crates`);
  }
  for (const [name, job] of workflowJobs(workflow)) {
    if (job.includes('pnpm install --frozen-lockfile')) continue;
    const tests = job.split('\n').filter((line) => /cargo (?:test|nextest)/.test(line));
    assert.deepEqual(tests.filter((line) => /--set=installed|--workspace/.test(line)), [], `${name} cannot test the installed crates`);
  }
});

test('the Linux job checks, lints and tests each crate cut from the app beside it', () => {
  const workflow = readFileSync(path.join(process.cwd(), '.github', 'workflows', 'windows-beta-check.yml'), 'utf8');
  const lines = workflow.split('\n').filter((line) => /\bcargo (?:check|clippy|nextest run) .*rust-test-crates\.mjs --set=app\)/.test(line));
  assert.equal(lines.length, 3, 'the check, the lint and the Linux-only tests of the app');
  const named = execFileSync(process.execPath, ['scripts/ci/rust-test-crates.mjs', '--set=app'], { encoding: 'utf8', env: { ...process.env, RUST_CRATES: undefined } });
  const areas = areaCrates(process.cwd());
  assert.ok(areas.length > 0);
  assert.equal(named.trim(), ['ontology-atlas', ...areas].map((name) => `-p ${name}`).join(' '));
});
