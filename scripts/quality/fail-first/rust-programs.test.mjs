import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { siteDataProgramPath } from '../../packaging/build-site-data.mjs';
import { placeRustPrograms } from './rust-programs.mjs';

function checkout(parent, name, source) {
  const root = path.join(parent, name);
  const crate = path.join(root, 'src-tauri', 'crates', 'site-data');
  mkdirSync(path.join(crate, 'src'), { recursive: true });
  for (const [file, body] of [['src-tauri/Cargo.toml', ''], ['src-tauri/Cargo.lock', '']]) writeFileSync(path.join(root, file), body);
  writeFileSync(path.join(crate, 'Cargo.toml'), '[package]\n');
  writeFileSync(path.join(crate, 'src', 'main.rs'), source);
  return root;
}

test('gives the copy a built program only when both hold the same sources', (t) => {
  const parent = mkdtempSync(path.join(tmpdir(), 'fail-first-rust-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const root = checkout(parent, 'caller', 'fn main() {}');
  const program = siteDataProgramPath(root);
  mkdirSync(path.dirname(program), { recursive: true });
  writeFileSync(program, 'built');
  const same = checkout(parent, 'same', 'fn main() {}');
  const older = checkout(parent, 'older', 'fn main() { old() }');
  placeRustPrograms(root, same);
  placeRustPrograms(root, older);
  assert.equal(existsSync(siteDataProgramPath(same)), true);
  assert.equal(existsSync(siteDataProgramPath(older)), false);
});
