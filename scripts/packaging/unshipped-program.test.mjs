import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { UNSHIPPED_RELEASE } from '../lib/unshipped-release.mjs';
import { localProgramKey, programKey } from '../mcp/server-build/program-cache.mjs';
import { UNSHIPPED_MARK, hostProgramTriple, unshippedProblem } from './rust-mcp-program.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');

function programs(t) {
  const folder = mkdtempSync(path.join(tmpdir(), 'atlas-unshipped-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const plant = (name, bytes) => {
    writeFileSync(path.join(folder, name), bytes);
    return path.join(folder, name);
  };
  return {
    shipping: plant('shipping', 'machine code'),
    local: plant('local', `machine code ${UNSHIPPED_MARK} more`),
    empty: plant('empty', ''),
  };
}

test('a local build and an empty stand-in are refused, a shipping program is not', (t) => {
  const { shipping, local, empty } = programs(t);
  assert.equal(unshippedProblem(shipping), null);
  assert.match(unshippedProblem(local), /local build.*pnpm mcp:build-binary/);
  assert.match(unshippedProblem(empty), /empty stand-in.*pnpm mcp:build-binary/);
});

test('the MCP bundle and the shipped program\'s speed gate both refuse a local build', (t) => {
  const { local } = programs(t);
  const run = (...args) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8' });
  const bundle = run('scripts/packaging/build-mcp-bundle.mjs', '--check', `--program=${hostProgramTriple()}=${local}`);
  assert.notEqual(bundle.status, 0);
  assert.match(bundle.stderr, /local build without the shipping settings/);
  const speed = run('scripts/perf/perf-mcp-scale.mjs', '--check', `--server=${local}`);
  assert.equal(speed.status, 2);
  assert.match(speed.stderr, /local build without the shipping settings/);
});

test('the program and the app\'s build script spell the mark and its variable the same way', () => {
  const program = read('src-tauri/crates/mcp-server/src/main.rs');
  const appBuild = read('src-tauri/build.rs');
  assert.ok(program.includes(`"${UNSHIPPED_MARK}"`));
  assert.ok(appBuild.includes(`"${UNSHIPPED_MARK}"`));
  assert.ok('ATLAS_UNSHIPPED_BUILD' in UNSHIPPED_RELEASE);
  assert.ok(program.includes('option_env!("ATLAS_UNSHIPPED_BUILD")'));
  assert.ok(appBuild.includes('env::var_os("ATLAS_UNSHIPPED_BUILD")'));
});

test('a shipping build never takes a local one from the clone\'s store', () => {
  const asked = { rustc: () => 'rustc 1.100.0\nhost: test\n', env: {} };
  assert.notEqual(localProgramKey(ROOT, asked), programKey(ROOT, asked));
});

test('no command that packages the app builds the local program', () => {
  const scripts = JSON.parse(read('package.json')).scripts;
  const packaging = Object.entries(scripts).filter(([, command]) => command.includes('tauri build'));
  assert.ok(packaging.length > 3, 'if no packaging command is found this guards nothing');
  for (const [name, command] of packaging) {
    assert.ok(command.indexOf('pnpm mcp:build-binary') < command.indexOf('tauri build') && command.includes('pnpm mcp:build-binary'), name);
    assert.ok(!command.includes('mcp:build-local'), name);
  }
});
