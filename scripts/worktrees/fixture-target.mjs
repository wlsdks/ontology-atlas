/** Planted worktrees and Cargo folders for the worktree script tests; no test here runs Cargo. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { hostProgramTriple } from '../packaging/rust-mcp-program.mjs';

/** This Mac's own target, so the hook, which asks for itself, finds the planted donors; any name elsewhere. */
export const HOST = hostProgramTriple('darwin', process.arch) ?? 'aarch64-apple-darwin';
const DAY_MS = 24 * 60 * 60 * 1000;

/** The test process's environment without what a Git hook or CI adds, which the fixtures must not see. */
export const PLAIN_ENV = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_') && !['CI', 'CARGO_TARGET_DIR', 'CARGO_BUILD_BUILD_DIR', 'OATLAS_SEED_WORKTREES'].includes(name)));

export const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: PLAIN_ENV }).trim();

export function put(root, file, text = '') {
  const full = path.join(root, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, text);
  return full;
}

/** A `Cargo.lock` of registry packages (`name@version`) and workspace ones (`name`). */
export function lockFile(...packages) {
  return ['version = 4', ...packages.map((each) => {
    const [name, version] = each.split('@');
    return version
      ? `[[package]]\nname = "${name}"\nversion = "${version}"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\nchecksum = "00"\n`
      : `[[package]]\nname = "${name}"\nversion = "0.1.0"\ndependencies = [\n "serde",\n]\n`;
  })].join('\n\n');
}

/** A repository in a temporary folder with a lock file and a pinned compiler, committed. */
export function plantRepository(lock) {
  const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'atlas-worktrees-test-')));
  const main = path.join(scratch, 'main');
  put(main, 'src-tauri/Cargo.lock', lock);
  put(main, 'rust-toolchain.toml', '[toolchain]\nchannel = "1.100.0"\n');
  put(main, '.gitignore', 'src-tauri/target/\n.claude/worktrees/\n');
  git(main, 'init', '-q', '-b', 'main');
  for (const [key, value] of [['user.email', 'test@example.com'], ['user.name', 'Fixture'], ['commit.gpgsign', 'false'], ['core.hooksPath', '/dev/null']]) git(main, 'config', key, value);
  git(main, 'add', '.');
  git(main, 'commit', '-qm', 'fixture');
  const worktree = (name) => {
    const folder = path.join(main, '.claude', 'worktrees', name);
    git(main, 'worktree', 'add', '-q', '--detach', folder);
    return folder;
  };
  return { scratch, main, worktree };
}

/** What Cargo leaves beside the units: its note about the compiler and, per profile, the files it locks. */
export function plantTarget(worktree, { release = '1.100.0', profiles = ['debug'] } = {}) {
  const target = path.join(worktree, 'src-tauri', 'target');
  put(target, '.rustc_info.json', JSON.stringify({ outputs: {
    1: { success: true, stdout: '___\nlib___.rlib\n' },
    2: { success: true, stdout: `rustc ${release} (0 2026-11-09)\nhost: ${HOST}\nrelease: ${release}\n` },
  } }));
  for (const profile of profiles) {
    for (const name of ['.cargo-lock', '.cargo-build-lock']) put(target, `${profile}/${name}`);
    mkdirSync(path.join(target, profile, 'build'), { recursive: true });
  }
  return target;
}

const hexOf = (hash) => Buffer.from(hash.toString(16).padStart(16, '0'), 'hex').reverse().toString('hex');

/** One unit folder with Cargo's notes: its own hash and the hashes it was built against. */
export function plantUnit(target, name, unit, { hash = 1n, uses = [], daysOld = 0, files = {}, profile = 'debug' } = {}) {
  const folder = path.join(target, profile, 'build', name, unit);
  const deps = uses.map((used) => `[7,"${name}",false,${used}]`).join(',');
  const planted = [
    put(folder, `fingerprint/lib-${name}`, hexOf(hash)),
    put(folder, `fingerprint/lib-${name}.json`, `{"rustc":4106920547260086991,"deps":[${deps}]}`),
    put(folder, `out/lib${name}.rlib`, `${name} built in ${target} for ${profile}`),
    ...Object.entries(files).map(([file, text]) => put(folder, file, text)),
  ];
  const at = new Date(Date.now() - daysOld * DAY_MS);
  for (const file of [...planted, path.join(folder, 'fingerprint'), path.join(folder, 'out'), folder]) utimesSync(file, at, at);
  return folder;
}
