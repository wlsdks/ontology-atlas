// The hooks are tested by running Git in a made-up checkout that holds the real hook files, the two
// build scripts and the launcher, with the build command replaced by a stub that records it ran and
// whether the launcher's marker was there while it ran.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const repository = path.resolve(import.meta.dirname, '..', '..', '..');
const COPIED = [
  '.githooks/post-merge',
  '.githooks/post-checkout',
  'scripts/mcp/server-build/rebuild-after-pull.mjs',
  'scripts/mcp/server-build/run-server-build.mjs',
  'scripts/mcp/server-build/build-command.mjs',
  'mcp/src/index.js',
];
const STUB = [
  "import { existsSync, writeFileSync } from 'node:fs';",
  "const marker = existsSync('src-tauri/binaries/.ontology-atlas-mcp-build.json');",
  "writeFileSync('build-ran.txt', JSON.stringify({ marker }));",
].join('\n');

function write(root, relative, text) {
  mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
  writeFileSync(path.join(root, relative), text);
}

function makeCheckout(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'atlas-hooks-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const relative of COPIED) {
    mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
    copyFileSync(path.join(repository, relative), path.join(root, relative));
  }
  chmodSync(path.join(root, '.githooks', 'post-merge'), 0o755);
  chmodSync(path.join(root, '.githooks', 'post-checkout'), 0o755);
  write(root, 'build-stub.mjs', STUB);
  write(root, '.gitignore', 'build-ran.txt\nsrc-tauri/binaries/\n');
  write(root, 'src-tauri/Cargo.toml', '[workspace]\n');
  write(root, 'src-tauri/crates/mcp-server/Cargo.toml', '[dependencies]\nshared-rules = { path = "../shared-rules" }\n');
  write(root, 'src-tauri/crates/mcp-server/src/main.rs', 'fn main() {}\n');
  write(root, 'src-tauri/crates/shared-rules/Cargo.toml', '[package]\n');
  write(root, 'src-tauri/crates/shared-rules/src/lib.rs', '\n');
  write(root, 'docs/guide.md', '# Guide\n');
  const env = {
    ...process.env,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: path.join(root, '.no-global-config'),
    GIT_AUTHOR_NAME: 'test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'test',
    GIT_COMMITTER_EMAIL: 'test@example.invalid',
    OATLAS_MCP_BUILD_COMMAND: 'node build-stub.mjs',
  };
  const git = (args, extra = {}) =>
    execFileSync('git', args, { cwd: root, env: { ...env, ...extra }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const quiet = { OATLAS_MCP_AUTO_BUILD: '0' };
  git(['init', '-q', '-b', 'main']);
  git(['config', 'core.hooksPath', '.githooks']);
  git(['add', '.']);
  git(['commit', '-q', '-m', 'start'], quiet);
  return { root, env, git, quiet };
}

/** Commits `files` on a side branch, returns to `main` without the hook, then merges with it. */
function mergeChange({ root, env, git, quiet }, files) {
  git(['checkout', '-q', '-b', 'side'], quiet);
  for (const [relative, text] of Object.entries(files)) write(root, relative, text);
  git(['add', '.'], quiet);
  git(['commit', '-q', '-m', 'change'], quiet);
  git(['checkout', '-q', 'main'], quiet);
  return execFileSync('git', ['merge', '-q', 'side'], { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

async function waitFor(check, ms) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (check()) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return check();
}

test('a merge that changes a crate the server is built from starts the build in the background', async (t) => {
  const checkout = makeCheckout(t);
  mergeChange(checkout, { 'src-tauri/crates/shared-rules/src/lib.rs': 'pub fn changed() {}\n' });
  const ran = path.join(checkout.root, 'build-ran.txt');
  assert.ok(await waitFor(() => existsSync(ran), 15_000), 'the stubbed build ran');
  assert.deepEqual(JSON.parse(readFileSync(ran, 'utf8')), { marker: true }, 'the launcher could see the build running');
  const marker = path.join(checkout.root, 'src-tauri', 'binaries', '.ontology-atlas-mcp-build.json');
  assert.ok(await waitFor(() => !existsSync(marker), 15_000), 'the marker is gone once the build ends');
  assert.ok(existsSync(path.join(checkout.root, '.git', 'mcp-server-build.log')), 'the log is in the Git folder');
});

test('a merge of docs, crate tests and notes starts nothing', async (t) => {
  const checkout = makeCheckout(t);
  mergeChange(checkout, {
    'docs/guide.md': '# Guide\n\nMore.\n',
    'src-tauri/crates/mcp-server/tests/protocol.rs': '\n',
    'src-tauri/crates/mcp-server/README.md': '# Notes\n',
  });
  await new Promise((resolve) => setTimeout(resolve, 1500));
  assert.equal(existsSync(path.join(checkout.root, 'build-ran.txt')), false);
  assert.equal(existsSync(path.join(checkout.root, '.git', 'mcp-server-build.log')), false);
});
