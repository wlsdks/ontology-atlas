import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { isPortableCrate } from '../ci/rust-test-crates.mjs';
import { appSource, areaCrates } from './area-crates.mjs';

const manifest = (name, kind) =>
  `[package]\nname = "${name}"\n\n[package.metadata.atlas]\nkind = "${kind}"\ndomain = "vault"\n\n[dependencies]\n`;

test('a crate cut from the app is checked as the app is, by what its manifest says', (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'area-crates-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [name, kind] of [['vault-desk', 'area'], ['name-match', 'rule']]) {
    const folder = path.join(root, 'src-tauri', 'crates', name);
    mkdirSync(path.join(folder, 'src'), { recursive: true });
    writeFileSync(path.join(folder, 'Cargo.toml'), manifest(name, kind));
    writeFileSync(path.join(folder, 'src', 'lib.rs'), 'pub fn add(a: u8, b: u8) -> u8 { a + b }');
  }
  assert.deepEqual(areaCrates(root), ['vault-desk']);

  const surface = appSource(areaCrates(root));
  assert.ok(surface.test('src-tauri/src/app_shell/window.rs'));
  assert.ok(surface.test('src-tauri/crates/vault-desk/src/grants.rs'));
  assert.ok(!surface.test('src-tauri/crates/name-match/src/lib.rs'));
  assert.ok(!surface.test('src-tauri/crates/vault-desk/tests/planted.rs'));
  assert.ok(!appSource([]).test('src-tauri/crates/vault-desk/src/grants.rs'));

  const crate = (name) => path.join(root, 'src-tauri', 'crates', name);
  assert.equal(isPortableCrate(crate('vault-desk')), false, 'its tests ran on macOS and Windows in the app');
  assert.equal(isPortableCrate(crate('name-match')), true);
});
