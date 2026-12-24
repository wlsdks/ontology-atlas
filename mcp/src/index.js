#!/usr/bin/env node
/**
 * ontology-atlas-mcp from a source checkout. The server is the Rust program `pnpm mcp:build-local`
 * builds into `src-tauri/binaries/local/`; this file only starts it, so every agent config that names
 * `node <checkout>/mcp/src/index.js` keeps working. It holds no server logic and imports nothing
 * from this package: a checkout that has not built the program must still be able to say so.
 *
 * "Older than the checkout" is the program's modification time against the newest file of the
 * crates it is built from (the `mcp-server` crate and every crate it names by path), the workspace
 * manifest and the lockfile. An embedded source hash would need the build to record it and this
 * file to read every source on each start; the modification time costs one stat per file, needs
 * nothing from the build, and errs toward asking for a rebuild, which `cargo` makes a no-op when
 * nothing changed. A pull, a branch switch or an edit all move a source's time past the program's.
 *
 * The Git hooks that rebuild the program after a pull ask this file which files are build inputs
 * (`serverBuildInputs`), so the hook and the staleness check cannot disagree; while that build runs
 * it leaves a marker (`BUILD_MARKER`) naming its process and log, and this file says so instead of
 * asking for a build that is already under way.
 *
 * Arguments, environment and the standard streams pass through unchanged. The program exits when
 * its input closes, so an agent that dies without signalling this file still ends it.
 */
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync, writeSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROGRAM = 'ontology-atlas-mcp';
const SERVER_CRATE = 'mcp-server';

/** In `src-tauri/binaries/`: `{ "pid": <build process>, "log": "<file>" }` while a build after a pull runs. */
export const BUILD_MARKER = `.${PROGRAM}-build.json`;

const TRIPLES = {
  'darwin arm64': 'aarch64-apple-darwin',
  'darwin x64': 'x86_64-apple-darwin',
  'win32 x64': 'x86_64-pc-windows-msvc',
  'linux x64': 'x86_64-unknown-linux-gnu',
  'linux arm64': 'aarch64-unknown-linux-gnu',
};

/**
 * One synchronous write: every refusal exits right after, and on macOS a piped `process.stderr` is
 * asynchronous, so a queued write could be lost and a harness would see only the exit code.
 */
function say(...lines) {
  try {
    writeSync(2, lines.map((line) => `[${PROGRAM}] ${line}\n`).join(''));
  } catch {
    // A closed stderr still leaves the exit code to say the program did not start.
  }
}

const BUILD_ADVICE = 'Run `pnpm mcp:build-local` in the checkout, then restart your agent.';

/** The crate folders `crate` is built from: itself and every crate its manifests name by `path`. */
function crateFolders(workspace, crate, found = new Set()) {
  const folder = path.join(workspace, 'crates', crate);
  if (found.has(folder) || !existsSync(path.join(folder, 'Cargo.toml'))) return found;
  found.add(folder);
  const manifest = readFileSync(path.join(folder, 'Cargo.toml'), 'utf8');
  for (const [, dependency] of manifest.matchAll(/\bpath\s*=\s*"\.\.\/([^"/]+)"/g)) {
    crateFolders(workspace, dependency, found);
  }
  return found;
}

/** Every file of `folder` that can change what is built; a crate's own tests and notes cannot. */
function* filesBuiltFrom(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (entry.isDirectory() && (entry.name === 'tests' || entry.name === 'target')) continue;
    if (entry.isFile() && entry.name.endsWith('.md')) continue;
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) yield* filesBuiltFrom(full);
    else yield full;
  }
}

/**
 * Whether `relative` (a path from the checkout root, `/`-separated as Git writes it) can change the
 * built program, judged by the same rule as the files `serverBuildInputs` lists. A file that is
 * gone counts by where it was, so a pull that deletes a source still asks for a build.
 */
export function isServerBuildInput(checkout, relative) {
  const workspace = path.join(checkout, 'src-tauri');
  const parts = relative.split('/');
  if (parts[0] !== 'src-tauri') return false;
  if (parts.length === 2) return parts[1] === 'Cargo.toml' || parts[1] === 'Cargo.lock';
  if (parts[1] !== 'crates' || parts.length < 4) return false;
  if (!crateFolders(workspace, SERVER_CRATE).has(path.join(workspace, 'crates', parts[2]))) return false;
  const inside = parts.slice(3);
  if (inside[0] === 'tests' || inside[0] === 'target') return false;
  return !(inside.length === 1 && inside[0].endsWith('.md'));
}

/** Every file the program is built from, or an empty list when this is not a full checkout. */
export function serverBuildInputs(checkout) {
  const workspace = path.join(checkout, 'src-tauri');
  const folders = crateFolders(workspace, SERVER_CRATE);
  if (folders.size === 0) return [];
  const files = [path.join(workspace, 'Cargo.toml'), path.join(workspace, 'Cargo.lock')];
  for (const folder of folders) files.push(...filesBuiltFrom(folder));
  return files.filter(existsSync);
}

/**
 * Where `pnpm mcp:build-local` puts this platform's program, or null on a platform Atlas does not
 * build for. The app is packaged from the folder above, so no local build can enter it.
 */
export function programPath(checkout) {
  const triple = TRIPLES[`${process.platform} ${process.arch}`];
  if (!triple) return null;
  return path.join(checkout, 'src-tauri', 'binaries', 'local', `${PROGRAM}-${triple}${process.platform === 'win32' ? '.exe' : ''}`);
}

/**
 * The program to start: the newer of the local build and the one the app is packaged from (CI places
 * its program there too), as `{ program, builtMs }`, or null. An empty file is the stand-in a debug
 * build of the app leaves for Tauri, never a program.
 */
export function builtProgram(checkout) {
  const local = programPath(checkout);
  if (local === null) return null;
  const built = [local, path.join(path.dirname(local), '..', path.basename(local))].flatMap((program) => {
    const file = statSync(program, { throwIfNoEntry: false });
    return file?.isFile() && file.size > 0 ? [{ program, builtMs: file.mtimeMs }] : [];
  });
  return built.sort((a, b) => b.builtMs - a.builtMs)[0] ?? null;
}

/** The log of a build after a pull that is still running, or null. */
export function runningBuildLog(checkout) {
  const marker = path.join(checkout, 'src-tauri', 'binaries', BUILD_MARKER);
  try {
    const { pid, log } = JSON.parse(readFileSync(marker, 'utf8'));
    process.kill(pid, 0);
    return typeof log === 'string' ? log : '';
  } catch (error) {
    // No marker, an unreadable one, or a build that ended without removing it. A process that
    // exists but belongs to someone else (EPERM) still counts as running.
    return error?.code === 'EPERM' ? '' : null;
  }
}

function refuseWhileBuilding(log) {
  say(
    'The MCP server is being built after a pull, so it was not started.',
    log ? `Restart your agent when the build finishes (log: ${log}).` : 'Restart your agent when the build finishes.',
  );
  process.exit(1);
}

function refuseNotBuilt() {
  say(
    'The MCP server is now a compiled program, and this checkout has not built it.',
    BUILD_ADVICE,
    'Your agent config is unchanged and will work after the build.',
  );
  process.exit(1);
}

function refuseUnsupported() {
  say(
    `The MCP server does not support ${process.platform} ${process.arch} yet.`,
    'It runs on macOS (Apple silicon and Intel), Windows (x64) and Linux (x64 and arm64).',
  );
  process.exit(1);
}

function refuseStale() {
  say('The built MCP server is older than this checkout, so it was not started.', BUILD_ADVICE);
  process.exit(1);
}

function launch(checkout) {
  if (programPath(checkout) === null) refuseUnsupported();
  const { program, builtMs } = builtProgram(checkout) ?? { program: null, builtMs: null };
  const inputs = serverBuildInputs(checkout);
  const newestMs = inputs.length === 0 ? null : Math.max(...inputs.map((file) => statSync(file).mtimeMs));
  const current = builtMs !== null && (newestMs === null || builtMs >= newestMs);
  if (!current) {
    const log = runningBuildLog(checkout);
    if (log !== null) refuseWhileBuilding(log);
    if (builtMs === null) refuseNotBuilt();
    refuseStale();
  }

  const child = spawn(program, process.argv.slice(2), { stdio: 'inherit' });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => child.kill(signal));
  child.on('error', (error) => {
    say(`Could not start ${program}: ${error.message}`, BUILD_ADVICE);
    process.exit(1);
  });
  child.on('exit', (code, signal) => {
    if (signal) {
      process.removeAllListeners(signal);
      process.kill(process.pid, signal);
    } else {
      process.exit(code ?? 1);
    }
  });
}

const self = fileURLToPath(import.meta.url);
// Not `import.meta.main`: a person's Node may be older than 24.2, where it is undefined and the server
// would end without a word.
// eslint-disable-next-line no-restricted-syntax -- this file refuses to be silent on an older Node
const entry = process.argv[1] && existsSync(process.argv[1]) ? realpathSync(process.argv[1]) : null;
if (entry === realpathSync(self)) launch(path.resolve(path.dirname(self), '..', '..'));
