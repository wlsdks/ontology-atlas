/**
 * Rust passes, one per workspace crate and kind (tests, clippy, the Windows clippy).
 *
 * A crate's key holds its own files and those of every workspace crate it depends on, every
 * `Cargo.toml`, `Cargo.lock`, the toolchain, Cargo's and nextest's configuration, the flags, the
 * environment, and each repository path its Rust reaches outside those folders (`crateReads`). A
 * climb out of them is resolved by `rust-climbs.mjs` or declared in `declared-climbs.mjs`; a crate
 * with any other is keyed on the whole content tree instead, and on the commit too when it starts
 * Git. What Cargo or the workspace cannot tell gives no key.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { APP_PACKAGE, MCP_PACKAGE, rustFilesOf as rustSources, withSourceReads, workspaceGraph } from '../../../ci/rust-impact.mjs';
import { rustTestCrates } from '../../../ci/rust-test-crates.mjs';
import { boundedClosure } from '../check-passes.mjs';
import { DECLARED_CLIMBS } from './declared-climbs.mjs';
import { climbingPaths } from './named-paths.mjs';
import { readsByClimbing } from './rust-climbs.mjs';
import { hashFolder } from './snapshot.mjs';

const WORKSPACE = 'src-tauri';
const MANIFEST = `${WORKSPACE}/Cargo.toml`;
const CRATES = `${WORKSPACE}/crates`;
const RUST_TEST_SCRIPT = 'scripts/ci/rust-test.mjs';
const WINDOWS_LINT_SCRIPT = 'scripts/ci/lint-rust-windows.mjs';
const INSTALLED_LOCK = 'node_modules/.pnpm/lock.yaml';
/** Files and folders that configure every crate's build, tests or lint. */
const WORKSPACE_FILES = [MANIFEST, `${WORKSPACE}/Cargo.lock`, `${WORKSPACE}/clippy.toml`, 'rust-toolchain.toml', 'rust-toolchain', '.gitattributes'];
const WORKSPACE_FOLDERS = ['.cargo', `${WORKSPACE}/.cargo`, `${WORKSPACE}/.config`];
const ENVIRONMENT = /^(?:CARGO|RUST|CLIPPY|NEXTEST|PROPTEST|CC|CXX|AR|RC|CFLAGS|CXXFLAGS|LDFLAGS|SDKROOT|MACOSX_DEPLOYMENT_TARGET)(?:_|$)|^(?:RUSTFLAGS|RUSTDOCFLAGS|RUSTC\w*)$/;
/** Where the build lands and how many jobs it gets, not what it says. */
const SAYS_NOTHING = new Set(['CARGO_TARGET_DIR', 'CARGO_HOME', 'RUSTUP_HOME', 'CARGO_MAKEFLAGS']);
/** Names a test reads to find the machine's own folders and programs; their values say nothing of the code. */
const MACHINE_NAMES = new Set(['HOME', 'PATH', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA']);
const ENVIRONMENT_READ = /\b(?:var|var_os|env!|option_env!)\(\s*"([A-Z][A-Z0-9_]*)"/g;

const TEST_FILE = /(?:^|\/)(?:tests?|benches|examples)\/|(?:^|\/|_)tests?\.rs$/;
const INCLUDED = /\binclude(?:_str|_bytes)?!\s*\([^;]*?\)/g;
const MANIFEST_BASE = /\bCARGO_MANIFEST_DIR\b|\bfile!\(/;
const ANY_BASE = /\bCARGO_MANIFEST_DIR\b|\bfile!\(|\bcurrent_dir\(\)|(?:Path::new|PathBuf::from)\("\.\."/;
/** What the app's build script and macros read beside its Rust: the files to bundle are named here. */
const APP_CONFIGURATION = /^src-tauri\/tauri[\w.]*\.conf\.json$/;
const STARTS_GIT = /Command::new\("git"\)|\bhardened_git\b|\bgit_command\b/;

const selection = (text) => {
  if (text === '--workspace') return { all: true };
  const names = [...text.matchAll(/(?:^| )-p ([a-z0-9_-]+)/g)].map((match) => match[1]);
  return names.length > 0 && text === names.map((name) => `-p ${name}`).join(' ') ? { names } : null;
};
const listed = (names) => names.map((name) => `-p ${name}`).join(' ');
/** Test-name filters after the crates, each a module or a part of one (`git::document::`): a run of some of a crate's tests. */
const MODULES = /^(.+?)((?: (?:[a-z0-9_]+::)+[a-z0-9_]*)+)$/;

/**
 * The Rust step `command` is, or null: what it selects, its kind, its flags, and the command that
 * runs a part of it. Only the shapes `checks:changed` plans are read.
 */
export function parseRustStep(command) {
  const test = /^(?:pnpm rust:test|node scripts\/ci\/rust-test\.mjs)(?: --)? (.+)$/.exec(command);
  if (test) {
    const [, crates = test[1], modules = ''] = MODULES.exec(test[1]) ?? [];
    const selected = selection(crates);
    return selected && {
      // The modules are in every key, so a pass of some tests never stands for the crate's.
      kind: 'rust-test', flags: modules.trim(), selected, report: 'junit',
      partCommand: (names) => `pnpm rust:test ${listed(names)}${modules}`,
      // One failing crate must not hide whether the others pass, and a crate without tests is no failure.
      runCommand: (names, config) => `pnpm rust:test ${listed(names)}${modules} --no-fail-fast --no-tests=pass --tool-config-file kept-passes:${config}`,
    };
  }
  const clippy = /^cargo clippy --manifest-path src-tauri\/Cargo\.toml (--workspace|-p .+?) --all-targets -- -D warnings$/.exec(command);
  if (clippy) {
    const selected = selection(clippy[1]);
    const partCommand = (names) => `cargo clippy --manifest-path ${MANIFEST} ${listed(names)} --all-targets -- -D warnings`;
    return selected && { kind: 'rust-clippy', flags: '--all-targets -D warnings', selected, partCommand, runCommand: partCommand };
  }
  const single = /^cargo test --manifest-path src-tauri\/Cargo\.toml -p ([a-z0-9_-]+)((?: --test [a-z0-9_]+)*)$/.exec(command);
  if (single) {
    return {
      kind: 'cargo-test', flags: single[2].trim(), selected: { names: [single[1]] },
      partCommand: () => command,
      // One failing test file must not hide whether the next one passes.
      runCommand: () => `${command} --no-fail-fast`,
    };
  }
  if (command === 'pnpm rust:lint:windows') {
    const partCommand = (names) => `RUST_CRATES="${names.join(' ')}" ${command}`;
    return { kind: 'rust-clippy-windows', flags: 'x86_64-pc-windows-msvc', selected: { windows: true }, partCommand, runCommand: partCommand };
  }
  return null;
}

/**
 * What `crate`'s Rust reaches outside the folders of the crates it is built from: `files`,
 * `folders`, `wide` each climb nobody can name, which makes the whole tree its input, `git` when it
 * starts Git (`gitHere` when a source nobody declared also reads a folder of the repository), `env`
 * the variables it reads. All of its own Rust counts; a dependency's counts only where it is compiled
 * into the crate, since its tests do not run here.
 */
function crateReads(crate, built, { snapshot, read, declared }) {
  const reads = { files: new Set(), folders: new Set(), wide: [], git: false, gitHere: [], env: new Set(), installed: false };
  if (crate.name === APP_PACKAGE) {
    for (const file of snapshot.paths.filter((path) => APP_CONFIGURATION.test(path))) {
      const named = climbingPaths(read(file), { file, crate: crate.dir, snapshot });
      for (const path of named.files) reads.files.add(path);
      for (const path of named.folders) reads.folders.add(path);
    }
  }
  const roots = rustFilesOf(crate, snapshot).flatMap((file) => declared[file]?.root ?? []);
  for (const pkg of built) {
    const own = pkg.name === crate.name;
    for (const file of rustFilesOf(pkg, snapshot)) {
      const text = read(file);
      const build = file === `${pkg.dir}/build.rs`;
      if (!own && !build && (TEST_FILE.test(file) || file.endsWith('tests.rs'))) continue;
      for (const [, name] of text.matchAll(ENVIRONMENT_READ)) if (!MACHINE_NAMES.has(name)) reads.env.add(name);
      if (own && STARTS_GIT.test(text)) reads.git = true;
      if (own && text.includes('node_modules')) reads.installed = true;
      const compiled = own || build ? text : text.replace(/#\[cfg\(test\)\]\s*mod \w+ \{[\s\S]*$/, '');
      const whole = own || build || MANIFEST_BASE.test(compiled);
      const scanned = whole ? compiled : [...text.matchAll(INCLUDED)].map((match) => match[0]).join('\n');
      const climbs = whole && ((own ? ANY_BASE : MANIFEST_BASE).test(compiled) || (own && roots.some((name) => compiled.includes(`${name}()`))));
      const named = climbingPaths(scanned, { file, crate: pkg.dir, snapshot, bare: !climbs });
      const climbed = climbs
        ? readsByClimbing(compiled, { crate: pkg.dir, snapshot, roots: own ? roots : [], declaration: declared[file] })
        : { files: [], folders: [], unknown: named.root ? ['a literal that climbs to the repository'] : [] };
      const isRead = (path) => !declared[file]?.notRead?.includes(path);
      const folders = [...[...named.folders].filter(isRead), ...climbed.folders];
      for (const path of [...[...named.files].filter(isRead), ...climbed.files]) reads.files.add(path);
      for (const path of folders) reads.folders.add(path);
      reads.wide.push(...climbed.unknown.map((climb) => `${file}: ${climb}`));
      const outside = folders.some((path) => !path.startsWith(`${crate.dir}/`) && path !== crate.dir);
      if (own && !declared[file] && outside && STARTS_GIT.test(text)) reads.gitHere.push(file);
    }
  }
  return reads;
}

function rustFilesOf(pkg, snapshot) {
  return snapshot.paths.filter((path) => path.endsWith('.rs') && path.startsWith(`${pkg.dir}/`)
    && !(pkg.name === APP_PACKAGE && path.startsWith(`${CRATES}/`)));
}

/**
 * `name` and every crate it is built from, in any dependency kind, with the crates whose folder its
 * own Rust names (`named`); the app also holds the MCP program.
 */
export function builtFrom(name, graph) {
  const byName = new Map(graph.packages.map((pkg) => [pkg.name, pkg]));
  const reached = new Set();
  const queue = [name, ...(byName.get(name)?.named ?? []), ...(name === APP_PACKAGE ? [MCP_PACKAGE] : [])];
  while (queue.length > 0) {
    const next = queue.pop();
    if (reached.has(next) || !byName.has(next)) continue;
    reached.add(next);
    queue.push(...byName.get(next).deps);
  }
  return [...reached].sort().map((each) => byName.get(each));
}

function answer(spawn, root, program, args) {
  const result = spawn(program, args, { cwd: root, encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 });
  return result.status === 0 && typeof result.stdout === 'string' ? result.stdout.trim() : null;
}

/** The versions of the programs that judge, or null when one does not answer. */
function rustTools({ root, spawn = spawnSync }) {
  const versions = [['rustc', ['-vV']], ['cargo', ['-V']], ['cargo', ['clippy', '-V']], ['cargo', ['nextest', '-V']], ['git', ['--version']]]
    .map(([program, args]) => answer(spawn, root, program, args));
  return versions.includes(null) ? null : versions.join('\n');
}

function cargoWorkspace({ root, spawn = spawnSync }) {
  const metadata = answer(spawn, root, 'cargo', ['metadata', '--no-deps', '--offline', '--format-version', '1', '--manifest-path', MANIFEST]);
  if (metadata === null) return null;
  const graph = workspaceGraph(JSON.parse(metadata), root);
  const everyKind = ({ deps, testDeps }) => [...deps, ...testDeps];
  const named = new Map(withSourceReads(graph, rustSources(root)).packages.map((pkg) => [pkg.name, everyKind(pkg)]));
  return { packages: graph.packages.map((pkg) => ({ ...pkg, deps: everyKind(pkg), named: named.get(pkg.name) })) };
}

function personalCargoConfig(env) {
  const home = env.CARGO_HOME || join(homedir(), '.cargo');
  return ['config.toml', 'config'].map((name) => {
    try { return readFileSync(join(home, name), 'utf8'); } catch { return ''; }
  }).join('\0');
}

/**
 * What every key of one Rust step shares, read once before and once after the run; null when
 * something the verdict depends on cannot be read. `units` are the crates the step selects.
 */
export function rustContext(step, {
  root = process.cwd(), snapshot, env = process.env, spawn = spawnSync, prepare = [],
  tools = rustTools, workspace = cargoWorkspace, personal = personalCargoConfig, declared = DECLARED_CLIMBS,
} = {}) {
  if (!snapshot || env.RUST_CRATES !== undefined) return null;
  try {
    const versions = tools({ root, spawn });
    const graph = workspace({ root, spawn });
    if (!versions || !graph) return null;
    const known = new Set(graph.packages.map((pkg) => pkg.name));
    const units = step.selected.all ? [...known].sort()
      : step.selected.windows ? rustTestCrates(join(root, WORKSPACE)).platform
        : [...new Set(step.selected.names)];
    if (units.length === 0 || units.some((name) => !known.has(name))) return null;
    const scripts = boundedClosure([
      ...(step.kind === 'rust-test' ? [RUST_TEST_SCRIPT] : []),
      ...(step.kind === 'rust-clippy-windows' ? [WINDOWS_LINT_SCRIPT] : []),
    ], { root, checkEscapes: false });
    if (!scripts.bounded) return null;
    const manifests = snapshot.paths.filter((path) => path.startsWith(`${CRATES}/`) && /\/(?:Cargo|\.?clippy)\.toml$/.test(path));
    const names = Object.keys(env).filter((name) => ENVIRONMENT.test(name) && !SAYS_NOTHING.has(name)).sort();
    const shared = [
      `kind\0${step.kind}\0${step.flags}`, `prepare\0${prepare.join('\0')}`, `tools\0${versions}`,
      `personal\0${personal(env)}`, ...names.map((name) => `env\0${name}=${env[name]}`),
      ...[...WORKSPACE_FILES, ...manifests, ...scripts.files].map((path) => `${path}\0${snapshot.fileDigest(path)}`),
      ...WORKSPACE_FOLDERS.map((folder) => `${folder}\0${snapshot.folderDigest(folder)}`),
    ];
    return { root, snapshot, env, graph, units, shared, declared, wide: new Map(), commit: new Map() };
  } catch {
    return null;
  }
}

/** The parts of one crate's key, by name; `crateKey` hashes them. */
function crateInputs(name, context) {
  const { snapshot, graph, env, root, declared } = context;
  const built = builtFrom(name, graph);
  const crate = built.find((pkg) => pkg.name === name);
  const reads = crateReads(crate, built, { snapshot, read: (file) => readFileSync(join(root, file), 'utf8'), declared });
  const parts = built.map((pkg) => `${pkg.dir}\0${snapshot.folderDigest(pkg.dir, pkg.name === APP_PACKAGE ? [CRATES] : [])}`);
  for (const path of [...reads.files].sort()) parts.push(`${path}\0${snapshot.fileDigest(path)}`);
  for (const path of [...reads.folders].sort()) parts.push(`${path}\0${snapshot.folderDigest(path)}`);
  for (const variable of [...reads.env].sort()) parts.push(`env\0${variable}=${env[variable] ?? ''}`);
  if (reads.installed) parts.push(`${INSTALLED_LOCK}\0${snapshot.fileDigest(INSTALLED_LOCK)}`);
  const wide = reads.wide.length > 0;
  if (wide) parts.push(`tree\0${snapshot.tree}`);
  if (wide ? reads.git : reads.gitHere.length > 0) parts.push(`head\0${snapshot.head}`);
  // The app's build and tests look at the folder the web build fills; Git ignores it.
  if (name === APP_PACKAGE) parts.push(`app folder\0${hashFolder(join(root, WORKSPACE, 'target/desktop-frontend')) ?? 'none'}`);
  return { parts, reads };
}

/**
 * One crate's key, or null; `context.wide` gets the climbs that made its key the whole tree, and
 * `context.commit` the files that start Git and read the repository, which put the commit in it.
 */
export function crateKey(name, context) {
  try {
    const hash = createHash('sha256');
    const { parts, reads } = crateInputs(name, context);
    if (reads.wide.length > 0) context.wide.set(name, reads.wide);
    if (reads.gitHere.length > 0) context.commit.set(name, reads.gitHere);
    for (const part of [`crate\0${name}`, ...context.shared, ...parts]) hash.update(`${part}\0\n`);
    return hash.digest('hex');
  } catch {
    return null;
  }
}

/**
 * Per-crate outcomes of a nextest run from its JUnit report. `exact` is false when the report cannot
 * be read: nextest ends with 100 when tests failed, and with `--no-fail-fast` every other ran.
 * A crate the report does not name after a failure stays untold.
 */
export function nextestOutcomes(text, { code, units }) {
  const outcomes = new Map();
  if ((code !== 0 && code !== 100) || typeof text !== 'string' || !/<testsuites\b[\s\S]*<\/testsuites>/.test(text)) return outcomes;
  for (const [, attributes, body] of text.matchAll(/<testsuite\b([^>]*)>([\s\S]*?)<\/testsuite>/g)) {
    const name = /\bname="([^":]+)/.exec(attributes)?.[1];
    if (!name) return new Map();
    const before = outcomes.get(name) ?? { passed: true, steady: true, seconds: 0 };
    outcomes.set(name, {
      passed: before.passed && !/<(?:failure|error)\b/.test(body),
      steady: before.steady && !/<(?:flakyFailure|flakyError|rerunFailure|rerunError)\b/.test(body),
      seconds: before.seconds + Number(/\btime="([\d.]+)"/.exec(attributes)?.[1] ?? 0),
    });
  }
  if (code === 0) for (const name of units) if (!outcomes.has(name)) outcomes.set(name, { passed: true, steady: true, seconds: 0 });
  return outcomes;
}

/** The nextest configuration that writes one run's report to `file`. */
export function junitConfig(file) {
  return `[profile.default.junit]\npath = ${JSON.stringify(file)}\nstore-failure-output = false\n`;
}
