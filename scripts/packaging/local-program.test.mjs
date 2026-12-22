import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { programPath } from '../../mcp/src/index.js';
import { SITE_DATA_CARGO_BUILD, siteDataProgramPath } from './build-site-data.mjs';
import { shippedProgramProblem } from './check-shipped-program.mjs';
import { cargoProgramPath, hostProgramTriple, sidecarPath } from './rust-mcp-program.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (file) => readFileSync(path.join(ROOT, file), 'utf8');
const TRIPLE = hostProgramTriple();

test('a local build never lands where a program that ships is built or packaged from', () => {
  assert.notEqual(programPath(ROOT), sidecarPath(ROOT, TRIPLE));
  const built = (profile) => cargoProgramPath(ROOT, TRIPLE, TRIPLE, profile, {});
  assert.notEqual(built('local'), built('release'));
  const { externalBin } = JSON.parse(read('src-tauri/tauri.conf.json')).bundle;
  assert.deepEqual(externalBin.map((name) => path.join(ROOT, 'src-tauri', `${name}-${TRIPLE}`)), [sidecarPath(ROOT, TRIPLE).replace(/\.exe$/, '')]);
  assert.ok(SITE_DATA_CARGO_BUILD.join(' ').includes('--profile local'));
  assert.equal(path.dirname(siteDataProgramPath(ROOT)), path.join(ROOT, 'src-tauri', 'target', 'local'));
});

test('every command that packages the app builds the shipping program first', () => {
  const scripts = JSON.parse(read('package.json')).scripts;
  const packaging = Object.entries(scripts).filter(([, command]) => command.includes('tauri build'));
  assert.ok(packaging.length > 3, 'if no packaging command is found this guards nothing');
  for (const [name, command] of packaging) {
    const built = command.indexOf('pnpm mcp:build-binary');
    assert.ok(built >= 0 && built < command.indexOf('tauri build'), name);
    assert.ok(!command.includes('mcp:build-local'), name);
  }
});

test('the MCP bundle takes no empty stand-in for a program', (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), 'atlas-stand-in-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const empty = path.join(folder, 'program');
  writeFileSync(empty, '');
  const run = (...args) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8' });
  const bundle = run('scripts/packaging/build-mcp-bundle.mjs', '--check', `--program=${TRIPLE}=${empty}`);
  assert.notEqual(bundle.status, 0);
  assert.match(bundle.stderr, /program is missing/);
});

test('packaging the app looks at the program it copies, and refuses a missing or empty one', (t) => {
  const conf = JSON.parse(read('src-tauri/tauri.conf.json'));
  assert.equal(conf.build.beforeBundleCommand, 'node scripts/packaging/check-shipped-program.mjs');
  const root = mkdtempSync(path.join(tmpdir(), 'atlas-shipped-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.match(shippedProgramProblem(root, TRIPLE), /missing or an empty stand-in/);
  mkdirSync(path.dirname(sidecarPath(root, TRIPLE)), { recursive: true });
  writeFileSync(sidecarPath(root, TRIPLE), '');
  assert.match(shippedProgramProblem(root, TRIPLE), /missing or an empty stand-in/);
  writeFileSync(sidecarPath(root, TRIPLE), 'program');
  assert.equal(shippedProgramProblem(root, TRIPLE), null);
});

test('the development app carries the program the Git hooks keep current', () => {
  const { externalBin } = JSON.parse(read('src-tauri/tauri.dev.conf.json')).bundle;
  assert.deepEqual(externalBin.map((name) => path.join(ROOT, 'src-tauri', `${name}-${TRIPLE}`)), [programPath(ROOT).replace(/\.exe$/, '')]);
});

test('--local refuses another target and a debug build', () => {
  const run = (...args) => spawnSync(process.execPath, ['scripts/packaging/build-mcp-binary.mjs', '--local', ...args], { cwd: ROOT, encoding: 'utf8' });
  const other = TRIPLE === 'x86_64-pc-windows-msvc' ? 'aarch64-apple-darwin' : 'x86_64-pc-windows-msvc';
  assert.match(run('--target', other).stderr, /this computer only/);
  assert.match(run('--debug').stderr, /two builds/);
});
