import assert from 'node:assert/strict';
import test from 'node:test';

import { macosOnlyRustOf } from './rust-impact.mjs';
import { macosOnlyRust, onlyOnMacos } from './rust-macos-files.mjs';

test('a condition is macOS alone only when no other system can meet it', () => {
  for (const condition of ['target_os = "macos"', 'all(test, target_os = "macos")', 'all(target_os = "macos", not(test))', 'all(unix, all(target_os = "macos", test))']) {
    assert.equal(onlyOnMacos(condition), true, condition);
  }
  for (const condition of ['not(target_os = "macos")', 'any(target_os = "macos", test)', 'any(target_os = "macos", target_os = "linux")', 'all(unix, not(target_os = "macos"))', 'unix']) {
    assert.equal(onlyOnMacos(condition), false, condition);
  }
});

test('a macOS module brings its file and folder, wherever the module line stands', () => {
  const only = macosOnlyRust([
    { file: 'src-tauri/src/lib.rs', text: '#[cfg(target_os = "macos")]\nmod tray;\n#[cfg(any(target_os = "macos", test))]\nmod shared;\nmod plain;\n' },
    { file: 'src-tauri/src/load.rs', text: '#[cfg(target_os = "macos")]\n#[allow(dead_code)]\npub(super) mod probe;\n#[cfg(target_os = "macos")]\nfn here() {}\nmod after;\n' },
    { file: 'src-tauri/src/alone.rs', text: '//! Notes.\n#![cfg(target_os = "macos")]\n' },
  ]);
  for (const file of ['src-tauri/src/tray.rs', 'src-tauri/src/tray/mod.rs', 'src-tauri/src/tray/menu.rs', 'src-tauri/src/load/probe.rs', 'src-tauri/src/alone.rs']) assert.equal(only(file), true, file);
  for (const file of ['src-tauri/src/lib.rs', 'src-tauri/src/shared.rs', 'src-tauri/src/plain.rs', 'src-tauri/src/load/after.rs', 'src-tauri/src/trayless.rs']) assert.equal(only(file), false, file);
});

test('this workspace: files no other system compiles are found, and shared ones are not', () => {
  const only = macosOnlyRustOf(process.cwd());
  for (const file of ['src-tauri/src/app_shell/tray.rs', 'src-tauri/src/app_shell/open_file_limit.rs', 'src-tauri/src/work_status/agent_sessions/call.rs', 'src-tauri/src/system_calls/macos/host.rs']) {
    assert.equal(only(file), true, file);
  }
  for (const file of ['src-tauri/src/lib.rs', 'src-tauri/src/app_shell/mod.rs']) assert.equal(only(file), false, file);
});
