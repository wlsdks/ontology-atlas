// The hooks are tested by running Git in a made-up checkout that holds the real hook files, the two
// build scripts and the launcher, with the build command replaced by a stub that records it ran and
// whether the launcher's marker was there while it ran.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unwatchFile, watchFile, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

const repository = path.resolve(import.meta.dirname, '..', '..', '..');
const ENTRIES = [
  '.githooks/post-merge',
  '.githooks/post-checkout',
  'scripts/mcp/server-build/rebuild-after-pull.mjs',
  'scripts/mcp/server-build/run-server-build.mjs',
];

/**
 * The entries and every repository module they import, so a new import reaches the test checkout by
 * itself: one missing module stops the detached build before it starts, and nothing reports it here.
 */
function withImports(entries) {
  const found = new Set(entries);
  for (const file of found) {
    if (!/\.m?js$/.test(file)) continue;
    for (const [, target] of readFileSync(path.join(repository, file), 'utf8').matchAll(/^(?:import|export)\b[^;]*?from '(\.[^']+)';/gm)) {
      found.add(path.posix.join(path.posix.dirname(file), target));
    }
  }
  return [...found];
}
const COPIED = withImports(ENTRIES);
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

/** Commits `files` on a side branch, returns to `main` without the hook, then merges with it; returns the merge's stderr. */
function mergeChange({ root, env, git, quiet }, files) {
  git(['checkout', '-q', '-b', 'side'], quiet);
  for (const [relative, text] of Object.entries(files)) write(root, relative, text);
  git(['add', '.'], quiet);
  git(['commit', '-q', '-m', 'change'], quiet);
  git(['checkout', '-q', 'main'], quiet);
  const merge = spawnSync('git', ['merge', '-q', 'side'], { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.equal(merge.status, 0, merge.stderr);
  return merge.stderr;
}

/** The hook's one line when it starts a build; it prints it before Git returns, so its absence is final. */
const STARTED = /\[mcp\] The MCP server's sources changed; building it in the background/;

/**
 * Resolves once `check()` holds, looking again whenever one of `files` appears, changes or goes. It
 * polls their state: macOS can drop the last file event, and a wait on events then never ends.
 */
function whenTrue(check, files) {
  return new Promise((resolve) => {
    const look = () => {
      if (!check()) return;
      for (const file of files) unwatchFile(file, look);
      resolve();
    };
    for (const file of files) watchFile(file, { interval: 50 }, look);
    look();
  });
}

test('a merge that changes a crate the server is built from starts the build in the background', async (t) => {
  const checkout = makeCheckout(t);
  // The build is detached, so one that cannot load would never report and the wait below never end.
  execFileSync(process.execPath, ['--input-type=module', '-e', "await import('./scripts/mcp/server-build/build-command.mjs')"], { cwd: checkout.root, stdio: 'pipe' });
  assert.match(mergeChange(checkout, { 'src-tauri/crates/shared-rules/src/lib.rs': 'pub fn changed() {}\n' }), STARTED);
  const ran = path.join(checkout.root, 'build-ran.txt');
  const marker = path.join(checkout.root, 'src-tauri', 'binaries', '.ontology-atlas-mcp-build.json');
  // The stub writes its file while the marker stands; the marker goes when the build ends.
  await whenTrue(() => existsSync(ran) && !existsSync(marker), [ran, marker]);
  assert.deepEqual(JSON.parse(readFileSync(ran, 'utf8')), { marker: true }, 'the launcher could see the build running');
  assert.ok(existsSync(path.join(checkout.root, '.git', 'mcp-server-build.log')), 'the log is in the Git folder');
});

test('a merge of docs, crate tests and notes starts nothing', async (t) => {
  const checkout = makeCheckout(t);
  const stderr = mergeChange(checkout, {
    'docs/guide.md': '# Guide\n\nMore.\n',
    'src-tauri/crates/mcp-server/tests/protocol.rs': '\n',
    'src-tauri/crates/mcp-server/README.md': '# Notes\n',
  });
  // The hook decides and spawns before Git returns: no line means no build was started.
  assert.doesNotMatch(stderr, STARTED);
  assert.equal(existsSync(path.join(checkout.root, 'build-ran.txt')), false);
  assert.equal(existsSync(path.join(checkout.root, '.git', 'mcp-server-build.log')), false);
});
