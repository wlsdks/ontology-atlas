import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { programPath } from '../../../mcp/src/index.js';
import { KEEP, programKey, restoreProgram, storeFolder, storeProgram } from './program-cache.mjs';

const rustc = (version) => () => `rustc ${version}\nhost: test\n`;

function write(root, relative, text) {
  mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
  writeFileSync(path.join(root, relative), text);
}

function makeCheckout(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'atlas-store-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q', root]);
  write(root, 'src-tauri/Cargo.toml', '[workspace]\n');
  write(root, 'src-tauri/Cargo.lock', '# lock\n');
  write(root, 'src-tauri/crates/mcp-server/Cargo.toml', '[dependencies]\nshared-rules = { path = "../shared-rules" }\n');
  write(root, 'src-tauri/crates/mcp-server/src/main.rs', 'fn main() {}\n');
  write(root, 'src-tauri/crates/shared-rules/Cargo.toml', '[package]\n');
  write(root, 'src-tauri/crates/shared-rules/src/lib.rs', '\n');
  return root;
}

const place = (root, bytes) => write(root, path.relative(root, programPath(root)), bytes);

test('a second worktree with the same sources and compiler gets the stored program, written now', (t) => {
  const first = makeCheckout(t);
  const key = programKey(first, { rustc: rustc('1.100.0'), env: {} });
  place(first, 'built program');
  assert.ok(storeProgram(first, key));

  const second = makeCheckout(t);
  const store = storeFolder(first);
  assert.equal(programKey(second, { rustc: rustc('1.100.0'), env: {} }), key, 'the key reads content, not the checkout path');
  const old = new Date(2020, 0, 1);
  utimesSync(path.join(store, key), old, old);
  assert.equal(restoreProgram(second, { key, store }), 'restored');
  assert.equal(readFileSync(programPath(second), 'utf8'), 'built program');
  const newestInput = statSync(path.join(second, 'src-tauri/crates/mcp-server/src/main.rs')).mtimeMs;
  assert.ok(statSync(programPath(second)).mtimeMs >= newestInput, 'the launcher judges the restored program current');
});

test('a different source, compiler or Rust flag is a miss, and an unaskable compiler shares nothing', (t) => {
  const root = makeCheckout(t);
  const key = programKey(root, { rustc: rustc('1.100.0'), env: {} });
  assert.notEqual(programKey(root, { rustc: rustc('1.100.1'), env: {} }), key, 'E0514 came from mixing compilers');
  assert.notEqual(programKey(root, { rustc: rustc('1.100.0'), env: { RUSTFLAGS: '-C debuginfo=2' } }), key);
  assert.equal(programKey(root, { rustc: rustc('1.100.0'), env: { CARGO_BUILD_JOBS: '6' } }), key, 'a runner slot sets the job count');
  assert.equal(programKey(root, { rustc: rustc('1.100.0'), env: { HOME: '/elsewhere' } }), key, 'unrelated variables do not split the store');
  write(root, 'src-tauri/crates/shared-rules/src/lib.rs', 'pub fn changed() {}\n');
  assert.notEqual(programKey(root, { rustc: rustc('1.100.0'), env: {} }), key, 'a crate the server names by path');
  assert.equal(programKey(root, { rustc: () => null, env: {} }), null);
  assert.equal(restoreProgram(root, { key: null }), 'miss');
  assert.equal(restoreProgram(root, { key: 'f'.repeat(64) }), 'miss');
  assert.ok(!existsSync(programPath(root)));
});

test('the store keeps the newest programs', (t) => {
  const root = makeCheckout(t);
  place(root, 'program');
  for (let i = 0; i < KEEP + 3; i += 1) {
    const key = i.toString(16).padStart(64, '0');
    assert.ok(storeProgram(root, key));
    const at = new Date(2024, 0, 1 + i);
    utimesSync(path.join(storeFolder(root), key), at, at);
  }
  const kept = readdirSync(storeFolder(root)).filter((name) => !name.endsWith('.sha256')).sort();
  assert.equal(kept.length, KEEP);
  assert.equal(readdirSync(storeFolder(root)).length, 2 * KEEP, 'a checksum goes with its program');
  assert.ok(!kept.includes('0'.repeat(64)), 'the oldest went');
});

test('a stored program whose bytes or checksum went wrong is a miss and leaves the placed one alone', (t) => {
  const root = makeCheckout(t);
  const key = programKey(root, { rustc: rustc('1.100.0'), env: {} });
  place(root, 'built program');
  assert.ok(storeProgram(root, key));
  const store = storeFolder(root);
  place(root, 'the program already here');

  writeFileSync(path.join(store, key), 'built progrXm');
  assert.equal(restoreProgram(root, { key, store }), 'miss', 'a flipped byte');
  rmSync(path.join(store, `${key}.sha256`));
  assert.equal(restoreProgram(root, { key, store }), 'miss', 'no checksum, as an entry stored before checksums');
  assert.equal(readFileSync(programPath(root), 'utf8'), 'the program already here');
  assert.deepEqual(readdirSync(path.dirname(programPath(root))), [path.basename(programPath(root))], 'no copy is left behind');

  assert.ok(storeProgram(root, key), 'the next build stores a good program over the bad one');
  assert.equal(restoreProgram(root, { key, store }), 'restored');
});
