#!/usr/bin/env node
/**
 * Gives a new worktree the third-party crates another worktree of this clone already compiled, so
 * its first build compiles only this repository's own code. Whatever goes wrong, the worktree starts
 * empty, as before; `--say` prints why.
 *
 *   node scripts/worktrees/seed-rust-crates.mjs [--say] [--from=<worktree>]
 *
 * The `post-checkout` hook runs it when `git worktree add` makes a folder. Only the `debug` profile is
 * filled, which tests, clippy and the app's own build use: a release build spends most of its time
 * linking the whole program as one unit, so cloned crates saved it processor time and no waiting.
 *
 * What keeps it safe:
 * - Only packages `Cargo.lock` takes from a registry are cloned. Their sources never change under
 *   one version. A workspace crate is never cloned: Cargo judges it by modification times, so it
 *   would run the other worktree's code.
 * - The donor's Cargo locks are held while it is read, so a build there waits a few seconds and no
 *   unit is cloned half written.
 * - A build script's output that names its own folder is left out, because the donor may be deleted.
 *   Cargo runs that script again.
 * - The clone is made in the worktree's Git folder and renamed to `src-tauri/target/debug` in one
 *   step. If that folder appeared meanwhile, the clone is dropped.
 * - Cargo still compares every unit with its own fingerprint, so a unit built another way is not used.
 *
 * Files are cloned copy on write, so they take no space until one side changes. It does nothing in CI,
 * off macOS, on a disk that cannot clone, with `CARGO_TARGET_DIR` set, when `src-tauri/target/debug`
 * exists, or with `OATLAS_SEED_WORKTREES=0`.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { makeGit, parseWorktrees } from '../landing/bundle-branches.mjs';
import { hostProgramTriple, pinnedToolchain } from '../packaging/rust-mcp-program.mjs';
import { builtWith, filesIn, foldersIn, holdProfile, registryPackages, unitsIn } from './build-folder.mjs';

export const STAGING_PREFIX = 'atlas-target-seed-';
const PROFILE = 'debug';
const TIME_LIMIT_MS = 20_000;
/** When every donor is busy, the best one may only be seeding another worktree, which ends soon. */
const WAIT_FOR_SEEDER_SECONDS = 4;
/** Two finish sooner than one; eight took as long as one and ten times the processor time. */
const COPIES = 2;

const read = (file) => { try { return readFileSync(file, 'utf8'); } catch { return ''; } };
const targetOf = (worktree) => path.join(worktree, 'src-tauri', 'target');

/** The packages a donor can give: wanted here, from a registry there too, and present in its build folder. */
function offer(donor, wanted) {
  const theirs = registryPackages(read(path.join(donor, 'src-tauri', 'Cargo.lock')));
  const build = path.join(targetOf(donor), PROFILE, 'build');
  const packages = foldersIn(build).filter((name) => wanted.has(name) && theirs.has(name) && unitsIn(path.join(build, name)).length > 0);
  const matching = packages.filter((name) => [...wanted.get(name)].every((version) => theirs.get(name).has(version)));
  return { donor, build, packages, score: matching.length };
}

/** Every worktree that could give something, the fullest first and then the one built last. */
export function rankDonors({ root, worktrees, host }) {
  const wanted = registryPackages(read(path.join(root, 'src-tauri', 'Cargo.lock')));
  const release = pinnedToolchain(read(path.join(root, 'rust-toolchain.toml')));
  const device = statSync(root).dev;
  return worktrees
    .filter((donor) => path.resolve(donor) !== path.resolve(root) && builtWith(targetOf(donor), { release, host }))
    .map((donor) => offer(donor, wanted))
    .filter(({ score, build }) => score > 0 && statSync(build).dev === device)
    .map((row) => ({ ...row, builtAt: statSync(row.build).mtimeMs }))
    .sort((a, b) => b.score - a.score || b.builtAt - a.builtAt);
}

/** Clones package folders with their times kept; resolves false on the first failure or at the limit. */
async function clonePackages(build, packages, into, limitMs) {
  const share = Math.ceil(packages.length / COPIES);
  const copies = Array.from({ length: COPIES }, (_, at) => packages.slice(at * share, (at + 1) * share))
    .filter((names) => names.length > 0)
    .map((names) => spawn('/bin/cp', ['-c', '-p', '-R', ...names, into], { cwd: build, stdio: 'ignore' }));
  const stop = () => { for (const copy of copies) copy.kill('SIGKILL'); };
  const timer = setTimeout(stop, limitMs);
  const ended = await Promise.all(copies.map((copy) => new Promise((resolve) => {
    copy.on('error', () => resolve(false));
    copy.on('exit', (code) => resolve(code === 0));
  })));
  clearTimeout(timer);
  return ended.every(Boolean);
}

function anyFileNames(folder, needles) {
  return filesIn(folder).some((name) => {
    const file = path.join(folder, name);
    if (statSync(file).isDirectory()) return anyFileNames(file, needles);
    const bytes = readFileSync(file);
    return needles.some((needle) => bytes.includes(needle));
  });
}

/**
 * Removes each build script run whose output names the build folder it was made in, such as a list of
 * absolute paths that another crate reads. `root-output` is Cargo's note of where that was, which is an
 * earlier donor's folder when the unit was itself cloned.
 */
export function dropUnitsThatNameTheirFolder(build, donorTarget) {
  const dropped = [];
  for (const name of foldersIn(build)) {
    for (const unit of unitsIn(path.join(build, name))) {
      const folder = path.join(build, name, unit);
      if (!existsSync(path.join(folder, 'run'))) continue;
      const made = read(path.join(folder, 'run', 'root-output')).trim().split(`/${PROFILE}/build/`)[0];
      if (!anyFileNames(path.join(folder, 'out'), [donorTarget, made].filter(Boolean))) continue;
      rmSync(folder, { recursive: true, force: true });
      dropped.push(`${name}/${unit}`);
    }
  }
  return dropped;
}

/** Whether the disk that holds `folder` is APFS, the one macOS file system that clones files. */
export function clonesFiles(folder, ask = (program, args) => spawnSync(program, args, { encoding: 'utf8' }).stdout ?? '') {
  const device = ask('/bin/df', ['-P', folder]).trim().split('\n').at(-1)?.split(/\s/)[0];
  return Boolean(device) && ask('/sbin/mount', []).split('\n').some((line) => line.startsWith(`${device} on `) && line.includes('(apfs,'));
}

/** Leaves a folder out of Time Machine, as Cargo does for a build folder it makes itself. */
function leaveOutOfBackups(folder) {
  const value = Buffer.from('bplist00\x5f\x10\x11com.apple.backupd\x08\0\0\0\0\0\0\x01\x01\0\0\0\0\0\0\0\x01\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\x1c', 'latin1');
  spawnSync('/usr/bin/xattr', ['-wx', 'com.apple.metadata:com_apple_backup_excludeItem', value.toString('hex'), folder], { stdio: 'ignore' });
}

/** Clones one donor's packages into `into`, its locks held: 'cloned', 'busy' or 'failed'. */
async function cloneFrom({ donor, build, packages }, into, { wait, limitMs }) {
  const letGo = await holdProfile(path.dirname(build), { wait });
  if (!letGo) return 'busy';
  try {
    mkdirSync(into, { recursive: true });
    if (!(await clonePackages(build, packages, into, limitMs))) return 'failed';
  } finally {
    letGo();
  }
  dropUnitsThatNameTheirFolder(into, targetOf(donor));
  return 'cloned';
}

/** Why a worktree is left as it is before any donor is looked at, or null. */
export function refusal(root, { env, platform }) {
  if (env.CI) return 'CI keeps its own caches';
  if (env.OATLAS_SEED_WORKTREES === '0') return 'turned off by OATLAS_SEED_WORKTREES=0';
  if (env.CARGO_TARGET_DIR || env.CARGO_BUILD_BUILD_DIR) return 'Cargo is told to build elsewhere';
  if (platform !== 'darwin') return 'only macOS is supported';
  if (!existsSync(path.join(root, 'src-tauri', 'Cargo.lock'))) return 'there is no src-tauri/Cargo.lock';
  if (existsSync(path.join(targetOf(root), PROFILE))) return 'src-tauri/target/debug exists';
  return null;
}

/** Seeds `root` and resolves `{ seeded, reason }` or `{ seeded, donor, packages }`. */
export async function seedRustCrates(root, {
  env = process.env, platform = process.platform, host = hostProgramTriple(), git = makeGit(root), limitMs = TIME_LIMIT_MS,
  waitSeconds = WAIT_FOR_SEEDER_SECONDS, from = null,
} = {}) {
  const refused = refusal(root, { env, platform });
  if (refused) return { seeded: false, reason: refused };
  if (!clonesFiles(root)) return { seeded: false, reason: 'this disk does not clone files' };
  const worktrees = from ? [from] : parseWorktrees(git.out('worktree', 'list', '--porcelain')).map((tree) => tree.path);
  const donors = rankDonors({ root, worktrees, host });
  if (donors.length === 0) return { seeded: false, reason: 'no other worktree has crates built by this compiler' };
  const staging = mkdtempSync(path.join(git.out('rev-parse', '--absolute-git-dir'), STAGING_PREFIX));
  try {
    if (statSync(staging).dev !== statSync(root).dev) return { seeded: false, reason: 'its Git folder is on another disk' };
    for (const [offered, wait] of [...donors.map((donor) => [donor, 0]), [donors[0], waitSeconds]]) {
      const outcome = await cloneFrom(offered, path.join(staging, PROFILE, 'build'), { wait, limitMs });
      if (outcome === 'busy') continue;
      if (outcome === 'failed') return { seeded: false, reason: `cloning from ${offered.donor} did not finish` };
      const target = targetOf(root);
      if (mkdirSync(target, { recursive: true })) leaveOutOfBackups(target);
      if (existsSync(path.join(target, PROFILE))) return { seeded: false, reason: 'src-tauri/target/debug appeared meanwhile' };
      renameSync(path.join(staging, PROFILE), path.join(target, PROFILE));
      return { seeded: true, donor: offered.donor, packages: offered.packages.length };
    }
    return { seeded: false, reason: 'a build is running in every worktree that could give crates' };
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const say = (reason) => { if (process.argv.includes('--say')) console.log(`[seed] not seeded: ${reason}`); };
  try {
    const started = performance.now();
    const from = process.argv.find((arg) => arg.startsWith('--from='))?.slice('--from='.length);
    const result = await seedRustCrates(process.cwd(), { from });
    if (result.seeded) console.log(`[seed] ${result.packages} packages cloned from ${result.donor} in ${((performance.now() - started) / 1000).toFixed(1)} s`);
    else say(result.reason);
  } catch (error) {
    say(error instanceof Error ? error.message : String(error));
  }
}
