#!/usr/bin/env node
/**
 * Gives a new worktree the third-party crates another worktree of this clone already compiled, so
 * its first build compiles only this repository's own code. Whatever goes wrong, the worktree starts
 * empty, as before; `--say` prints why.
 *
 *   node scripts/worktrees/seed-rust-crates.mjs [--say] [--from=<worktree>]
 *
 * The `post-checkout` hook runs it when `git worktree add` makes a folder. The `debug` profile, which
 * tests, clippy and the app's development build use, the `local` profile, which `site-data` and an
 * agent's MCP server use, and the `release` profile, which the app and the MCP program ship from, are filled each on its own: one already there, without a donor or failing
 * leaves the other to go on. A release build spends most of its wait linking the whole program as one
 * unit, so its cloned crates save little waiting; they save the processor time of compiling every
 * crate again on all cores, which on a machine shared by several sessions slows all of them.
 *
 * What keeps it safe:
 * - Only packages `Cargo.lock` takes from a registry are cloned. Their sources never change under
 *   one version. A workspace crate is never cloned: Cargo judges it by modification times, so it
 *   would run the other worktree's code.
 * - The donor's Cargo locks are held while it is read, so a build there waits a few seconds and no
 *   unit is cloned half written.
 * - A build script's output that names its own folder is left out, because the donor may be deleted.
 *   Cargo runs that script again.
 * - The clone is made in the worktree's Git folder and renamed to `src-tauri/target/<profile>` in one
 *   step. If that folder appeared meanwhile, the clone is dropped.
 * - Cargo still compares every unit with its own fingerprint, so a unit built another way is not used.
 *
 * Files are cloned copy on write, so they take no space until one side changes. It does nothing in CI,
 * off macOS, on a disk that cannot clone, with `CARGO_TARGET_DIR` set, or with
 * `OATLAS_SEED_WORKTREES=0`; a profile is left alone when `src-tauri/target/<profile>` exists.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';

import { makeGit, parseWorktrees } from '../landing/bundle-branches.mjs';
import { hostProgramTriple, pinnedToolchain } from '../packaging/rust-mcp-program.mjs';
import { builtWith, filesIn, foldersIn, holdProfile, registryPackages, unitsIn } from './build-folder.mjs';

export const STAGING_PREFIX = 'atlas-target-seed-';
const PROFILES = Object.freeze(['debug', 'local', 'release']);
const TIME_LIMIT_MS = 20_000;
/** When every donor is busy, the best one may only be seeding another worktree, which ends soon. */
const WAIT_FOR_SEEDER_SECONDS = 4;
/** Of `cp`, when whole folders cannot be cloned: two finish sooner than one, eight as late as one. */
const COPIES = 2;

const read = (file) => { try { return readFileSync(file, 'utf8'); } catch { return ''; } };
const targetOf = (worktree) => path.join(worktree, 'src-tauri', 'target');

/** The packages a donor can give: wanted here, from a registry there too, and present in its build folder. */
function offer(donor, wanted, profile) {
  const theirs = registryPackages(read(path.join(donor, 'src-tauri', 'Cargo.lock')));
  const build = path.join(targetOf(donor), profile, 'build');
  const packages = foldersIn(build).filter((name) => wanted.has(name) && theirs.has(name) && unitsIn(path.join(build, name)).length > 0);
  const matching = packages.filter((name) => [...wanted.get(name)].every((version) => theirs.get(name).has(version)));
  return { donor, build, packages, score: matching.length };
}

/** Every worktree that could give something to `profile`, the fullest first and then the one built last. */
export function rankDonors({ root, worktrees, host, profile = 'debug' }) {
  const wanted = registryPackages(read(path.join(root, 'src-tauri', 'Cargo.lock')));
  const release = pinnedToolchain(read(path.join(root, 'rust-toolchain.toml')));
  const device = statSync(root).dev;
  return worktrees
    .filter((donor) => path.resolve(donor) !== path.resolve(root) && builtWith(targetOf(donor), { release, host }))
    .map((donor) => offer(donor, wanted, profile))
    .filter(({ score, build }) => score > 0 && statSync(build).dev === device)
    .map((row) => ({ ...row, builtAt: statSync(row.build).mtimeMs }))
    .sort((a, b) => b.score - a.score || b.builtAt - a.builtAt);
}

/** Runs programs side by side and says whether all ended well, or `late` when the limit stopped them. */
async function runAll(commands, cwd, limitMs) {
  const children = commands.map(([program, args]) => spawn(program, args, { cwd, stdio: 'ignore' }));
  let late = false;
  const timer = setTimeout(() => { late = true; for (const child of children) child.kill('SIGKILL'); }, limitMs);
  const ended = await Promise.all(children.map((child) => new Promise((resolve) => {
    child.on('error', () => resolve(false));
    child.on('exit', (code) => resolve(code === 0));
  })));
  clearTimeout(timer);
  return late ? 'late' : ended.every(Boolean) ? 'done' : 'failed';
}

/**
 * `clonefileat` clones a folder with everything in it in one call. macOS then tells its file-change
 * service of one change, where `cp` makes ten to twenty for each file: a new worktree's million
 * changes went to every program that watches files. Neither Node nor `cp` offers the call, and Perl
 * comes with macOS. The manual advises against whole folder trees; these are one package each.
 */
const CLONE_FOLDERS = 'my $into = shift; for (@ARGV) { exit 1 if syscall(462, -2, $_, -2, "$into/$_", 1) != 0 }';

/** Clones package folders with their times kept; resolves false on the first failure or at the limit. */
export async function clonePackages(build, packages, into, limitMs, perl = '/usr/bin/perl') {
  const whole = await runAll([[perl, ['-e', CLONE_FOLDERS, into, ...packages]]], build, limitMs);
  if (whole !== 'failed') return whole === 'done';
  rmSync(into, { recursive: true, force: true });
  mkdirSync(into, { recursive: true });
  const share = Math.ceil(packages.length / COPIES);
  const commands = Array.from({ length: COPIES }, (_, at) => packages.slice(at * share, (at + 1) * share))
    .filter((names) => names.length > 0)
    .map((names) => ['/bin/cp', ['-c', '-p', '-R', ...names, into]]);
  return (await runAll(commands, build, limitMs)) === 'done';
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
  const profile = path.basename(path.dirname(build));
  const dropped = [];
  for (const name of foldersIn(build)) {
    for (const unit of unitsIn(path.join(build, name))) {
      const folder = path.join(build, name, unit);
      if (!existsSync(path.join(folder, 'run'))) continue;
      const made = read(path.join(folder, 'run', 'root-output')).trim().split(`/${profile}/build/`)[0];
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
  spawnSync('xattr', ['-wx', 'com.apple.metadata:com_apple_backup_excludeItem', value.toString('hex'), folder], { stdio: 'ignore' });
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

/** Why a worktree's `profile` is left as it is before any donor is looked at, or null. */
export function refusal(root, { env, platform, profile }) {
  if (env.CI) return 'CI keeps its own caches';
  if (env.OATLAS_SEED_WORKTREES === '0') return 'turned off by OATLAS_SEED_WORKTREES=0';
  if (env.CARGO_TARGET_DIR || env.CARGO_BUILD_BUILD_DIR) return 'Cargo is told to build elsewhere';
  if (platform !== 'darwin') return 'only macOS is supported';
  if (!existsSync(path.join(root, 'src-tauri', 'Cargo.lock'))) return 'there is no src-tauri/Cargo.lock';
  if (existsSync(path.join(targetOf(root), profile))) return `src-tauri/target/${profile} exists`;
  return null;
}

/** Seeds one profile of `root` and resolves `{ seeded, reason }` or `{ seeded, donor, packages }`. */
async function seedProfile(root, profile, { worktrees, host, staging, limitMs, waitSeconds }) {
  const donors = rankDonors({ root, worktrees, host, profile });
  if (donors.length === 0) return { seeded: false, reason: 'no other worktree has crates built by this compiler' };
  for (const [offered, wait] of [...donors.map((donor) => [donor, 0]), [donors[0], waitSeconds]]) {
    const outcome = await cloneFrom(offered, path.join(staging, profile, 'build'), { wait, limitMs });
    if (outcome === 'busy') continue;
    if (outcome === 'failed') return { seeded: false, reason: `cloning from ${offered.donor} did not finish` };
    const target = targetOf(root);
    if (mkdirSync(target, { recursive: true })) leaveOutOfBackups(target);
    if (existsSync(path.join(target, profile))) return { seeded: false, reason: `src-tauri/target/${profile} appeared meanwhile` };
    renameSync(path.join(staging, profile), path.join(target, profile));
    return { seeded: true, donor: offered.donor, packages: offered.packages.length };
  }
  return { seeded: false, reason: 'a build is running in every worktree that could give crates' };
}

/** Seeds each profile of `root` on its own and resolves one result per profile, keyed by its name. */
export async function seedRustCrates(root, {
  env = process.env, platform = process.platform, host = hostProgramTriple(), git = makeGit(root), limitMs = TIME_LIMIT_MS,
  waitSeconds = WAIT_FOR_SEEDER_SECONDS, from = null, profiles = PROFILES,
} = {}) {
  const results = {};
  const open = profiles.filter((profile) => {
    const refused = refusal(root, { env, platform, profile });
    if (refused) results[profile] = { seeded: false, reason: refused };
    return !refused;
  });
  if (open.length === 0) return results;
  const leaveAll = (reason) => { for (const profile of open) results[profile] = { seeded: false, reason }; return results; };
  if (!clonesFiles(root)) return leaveAll('this disk does not clone files');
  const worktrees = from ? [from] : parseWorktrees(git.out('worktree', 'list', '--porcelain')).map((tree) => tree.path);
  const staging = mkdtempSync(path.join(git.out('rev-parse', '--absolute-git-dir'), STAGING_PREFIX));
  try {
    if (statSync(staging).dev !== statSync(root).dev) return leaveAll('its Git folder is on another disk');
    for (const profile of open) {
      try {
        results[profile] = await seedProfile(root, profile, { worktrees, host, staging, limitMs, waitSeconds });
      } catch (error) {
        results[profile] = { seeded: false, reason: error instanceof Error ? error.message : String(error) };
      }
    }
    return results;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const say = (reason) => { if (process.argv.includes('--say')) console.log(`[seed] not seeded: ${reason}`); };
  try {
    const started = performance.now();
    const from = process.argv.find((arg) => arg.startsWith('--from='))?.slice('--from='.length);
    const results = await seedRustCrates(process.cwd(), { from });
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    for (const [profile, result] of Object.entries(results)) {
      if (result.seeded) console.log(`[seed] ${profile}: ${result.packages} packages cloned from ${result.donor} (${seconds} s in all)`);
      else say(`${profile}: ${result.reason}`);
    }
  } catch (error) {
    say(error instanceof Error ? error.message : String(error));
  }
}
