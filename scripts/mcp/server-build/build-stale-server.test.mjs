// The build before a push runs in a made-up checkout with the build command replaced by a stub
// that writes the program (or fails), so each answer is judged by what the launcher would see.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { BUILD_MARKER, programPath } from '../../../mcp/src/index.js';
import { buildStaleServer, programState } from './build-stale-server.mjs';

function write(root, relative, text) {
  mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
  writeFileSync(path.join(root, relative), text);
}

function makeCheckout(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'atlas-prepush-build-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  write(root, 'src-tauri/Cargo.toml', '[workspace]\n');
  write(root, 'src-tauri/Cargo.lock', '\n');
  write(root, 'src-tauri/crates/mcp-server/Cargo.toml', '[package]\n');
  write(root, 'src-tauri/crates/mcp-server/src/main.rs', 'fn main() {}\n');
  const program = programPath(root);
  // The stub writes the program, counts its runs, and fails when asked to.
  write(root, 'build-stub.mjs', [
    "import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';",
    "import path from 'node:path';",
    "appendFileSync('build-runs.txt', 'ran\\n');",
    "if (process.env.STUB_FAILS) process.exit(1);",
    `mkdirSync(path.dirname(${JSON.stringify(program)}), { recursive: true });`,
    `writeFileSync(${JSON.stringify(program)}, 'program');`,
  ].join('\n'));
  const runs = () => (existsSync(path.join(root, 'build-runs.txt')) ? readFileSync(path.join(root, 'build-runs.txt'), 'utf8').split('\n').filter(Boolean).length : 0);
  const env = (extra = {}) => ({ ...process.env, OATLAS_MCP_BUILD_COMMAND: 'node build-stub.mjs', ...extra });
  return { root, program, runs, env };
}

const quiet = () => {};

test('a missing program is built before the push, and a current one is left alone', (t) => {
  const { root, runs, env } = makeCheckout(t);
  assert.equal(programState(root), 'missing');
  assert.equal(buildStaleServer(root, { env: env(), say: quiet }), 'built');
  assert.equal(programState(root), 'current');
  assert.equal(buildStaleServer(root, { env: env(), say: quiet }), 'current');
  assert.equal(runs(), 1);
});

test('a program older than a source is stale, and a failed build stops the push naming the command', (t) => {
  const { root, program, runs, env } = makeCheckout(t);
  write(root, path.relative(root, program), 'old program');
  utimesSync(program, 1_700_000_000, 1_700_000_000);
  assert.equal(programState(root), 'stale');
  const said = [];
  assert.equal(buildStaleServer(root, { env: env({ STUB_FAILS: '1' }), say: (line) => said.push(line) }), 'failed');
  assert.equal(runs(), 1);
  const [, log] = /run `pnpm mcp:build-local` and push again \(log: (.+)\)/.exec(said.at(-1));
  t.after(() => rmSync(path.dirname(log), { recursive: true, force: true }));
  assert.ok(existsSync(log), 'a failed build keeps its log');
});

test('a build after a pull that is still running is waited for elsewhere, never raced', (t) => {
  const { root, runs, env } = makeCheckout(t);
  write(root, `src-tauri/binaries/${BUILD_MARKER}`, `${JSON.stringify({ pid: process.pid, log: 'pull.log' })}\n`);
  assert.equal(buildStaleServer(root, { env: env(), say: quiet }), 'building elsewhere');
  assert.equal(runs(), 0);
});
