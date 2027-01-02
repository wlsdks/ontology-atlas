import assert from 'node:assert/strict';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';

import { holdLock } from '../lib/heavy-slots.mjs';
import { registryPackages, unusedUnits } from './build-folder.mjs';
import { HOST, PLAIN_ENV, git, lockFile, plantRepository, plantTarget, plantUnit, put } from './fixture-target.mjs';
import { STAGING_PREFIX, clonePackages, clonesFiles, dropUnitsThatNameTheirFolder, rankDonors, refusal, seedRustCrates } from './seed-rust-crates.mjs';

// The steps that clone and lock use macOS's own calls and `lockf`; elsewhere the script does nothing.
const onMac = { skip: process.platform !== 'darwin' && 'seeding runs on macOS only' };
const A = 'aaaaaaaaaaaaaaaa';
const B = 'bbbbbbbbbbbbbbbb';
const LOCK = lockFile('serde@1.0.0', 'tauri@2.0.0', 'our-crate');

let repository;
afterEach(() => { if (repository) rmSync(repository.scratch, { recursive: true, force: true }); repository = null; });

function plantDonor(name, options) {
  const worktree = repository.worktree(name);
  const target = plantTarget(worktree, options);
  return { worktree, target };
}
const seed = (worktree, options = {}) => seedRustCrates(worktree, { env: PLAIN_ENV, platform: 'darwin', host: HOST, waitSeconds: 0, ...options });
const build = (worktree, profile = 'debug') => path.join(worktree, 'src-tauri/target', profile, 'build');
const leftovers = (worktree) => readdirSync(git(worktree, 'rev-parse', '--absolute-git-dir')).filter((name) => name.startsWith(STAGING_PREFIX));

describe('what may be cloned', () => {
  it('reads the registry packages of a lock file and leaves out a name a workspace crate carries', () => {
    const wanted = registryPackages(lockFile('serde@1.0.0', 'syn@1.0.0', 'syn@2.0.0', 'our-crate', 'open-folder@3.0.0', 'open-folder'));
    assert.deepEqual([...wanted].map(([name, versions]) => [name, [...versions]]), [['serde', ['1.0.0']], ['syn', ['1.0.0', '2.0.0']]]);
  });

  it('knows a disk that clones from one that does not', () => {
    const said = (kind) => (program) => (program === '/bin/df' ? 'Filesystem 512-blocks\n/dev/disk9s1 10 1 9 1% /x\n' : `/dev/disk9s1 on /x (${kind}, local)\n`);
    assert.equal(clonesFiles('/x', said('apfs')), true);
    assert.equal(clonesFiles('/x', said('hfs')), false);
    assert.equal(clonesFiles('/x', () => ''), false);
  });

  it('drops a script run whose output names its own folder, the one it was first made in included', () => {
    repository = plantRepository(LOCK);
    const { target } = plantDonor('donor');
    const earlier = '/gone/target/debug/build/tauri/x/out';
    plantUnit(target, 'tauri', A, { files: { 'run/root-output': `${target}/debug/build/tauri/${A}/out`, 'out/lists/paths': `["${target}/debug/x.toml"]` } });
    plantUnit(target, 'tauri', B, { files: { 'run/root-output': earlier, 'out/paths': '/gone/target/debug/other.toml', 'out/libtauri.rlib': 'object code' } });
    // A compiled unit may carry the path in debug facts, and a script's own stdout is rewritten by Cargo.
    plantUnit(target, 'serde', A, { files: { 'out/serde.rs': 'mod private;' } });
    plantUnit(target, 'serde', B, { files: { 'run/root-output': target, 'run/stdout': `cargo:out=${target}`, 'out/libserde.rlib': 'object code' } });
    assert.deepEqual(dropUnitsThatNameTheirFolder(path.join(target, 'debug/build'), target).sort(), [`tauri/${A}`, `tauri/${B}`]);
    assert.deepEqual(readdirSync(path.join(target, 'debug/build/serde')), [A, B]);
  });
});

describe('when a worktree is left alone', () => {
  it('names the reason: CI, the switch, another build folder, another system, no lock file, a target', () => {
    repository = plantRepository(LOCK);
    const at = (env, platform = 'darwin', root = repository.main, profile = 'debug') => refusal(root, { env, platform, profile });
    assert.match(at({ CI: '1' }), /CI/);
    assert.match(at({ OATLAS_SEED_WORKTREES: '0' }), /OATLAS_SEED_WORKTREES/);
    assert.match(at({ CARGO_TARGET_DIR: '/x' }), /elsewhere/);
    assert.match(at({}, 'linux'), /macOS/);
    assert.match(at({}, 'darwin', repository.scratch), /Cargo\.lock/);
    assert.equal(at({}), null);
    mkdirSync(path.join(repository.main, 'src-tauri/target/debug'), { recursive: true });
    assert.match(at({}), /target\/debug exists/);
    assert.equal(at({}, 'darwin', repository.main, 'release'), null, 'a debug folder leaves release open');
  });
});

describe('which worktree gives', () => {
  it('prefers the one with the most of what the lock file wants, then the one built last', () => {
    repository = plantRepository(LOCK);
    const one = plantDonor('one');
    const all = plantDonor('all');
    const older = plantDonor('older');
    for (const { target } of [one, all, older]) plantUnit(target, 'serde', A);
    for (const { target } of [older, all]) plantUnit(target, 'tauri', A);
    plantUnit(all.target, 'our-crate', A);
    plantUnit(all.target, 'zerocopy', A); // Built there once, wanted by no lock file now.
    const fresh = repository.worktree('fresh');
    const worktrees = [one, older, all].map((donor) => donor.worktree).concat(fresh, repository.main);
    const ranked = rankDonors({ root: fresh, worktrees, host: HOST });
    assert.deepEqual(ranked.map((row) => [path.basename(row.donor), row.score]), [['all', 2], ['older', 2], ['one', 1]]);
    assert.deepEqual(ranked[0].packages, ['serde', 'tauri']);
  });

  it('never takes from another compiler or host, or from a folder of another layout', () => {
    repository = plantRepository(LOCK);
    const { worktree, target } = plantDonor('donor', { release: '1.99.1' });
    plantUnit(target, 'serde', A);
    const fresh = repository.worktree('fresh');
    const rank = (host = HOST) => rankDonors({ root: fresh, worktrees: [worktree], host });
    assert.deepEqual(rank(), []);
    plantTarget(worktree);
    assert.equal(rank().length, 1);
    assert.deepEqual(rank('another-host'), []);
    rmSync(path.join(target, 'debug/build/serde'), { recursive: true });
    put(target, `debug/build/serde-${A}/output`);
    assert.deepEqual(rank(), []);
  });
});

describe('seeding a worktree', onMac, () => {
  it('clones the registry packages with their times and nothing of ours, and the donor may go', async () => {
    repository = plantRepository(LOCK);
    const donor = plantDonor('donor');
    plantUnit(donor.target, 'serde', A, { daysOld: 3 });
    plantUnit(donor.target, 'our-crate', A);
    plantUnit(donor.target, 'serde', B, { files: { 'run/root-output': `${donor.target}/debug/build/serde/${B}/out`, 'out/paths': donor.target } });
    const fresh = repository.worktree('fresh');
    const result = await seed(fresh);
    assert.deepEqual(result.debug, { seeded: true, donor: donor.worktree, packages: 1 });
    assert.match(result.release.reason, /no other worktree/);
    assert.deepEqual(readdirSync(build(fresh)), ['serde']);
    assert.deepEqual(readdirSync(path.join(build(fresh), 'serde')), [A]);
    const unit = `serde/${A}/fingerprint/lib-serde`;
    assert.equal(statSync(path.join(build(fresh), unit)).mtimeMs, statSync(path.join(build(donor.worktree), unit)).mtimeMs);
    git(repository.main, 'worktree', 'remove', '--force', donor.worktree);
    assert.match(readFileSync(path.join(build(fresh), `serde/${A}/out/libserde.rlib`), 'utf8'), /serde built/);
    assert.deepEqual(leftovers(fresh), []);
  });

  it('passes over a donor a build holds, for the next one or for nothing', async () => {
    repository = plantRepository(LOCK);
    const best = plantDonor('best');
    for (const name of ['serde', 'tauri']) plantUnit(best.target, name, A);
    const lock = holdLock(path.join(best.target, 'debug/.cargo-build-lock'), { wait: false });
    assert.equal(await lock.ready, true);
    try {
      const alone = repository.worktree('alone');
      assert.match((await seed(alone)).debug.reason, /build is running/);
      assert.equal(existsSync(path.join(alone, 'src-tauri/target')), false);
      const next = plantDonor('next');
      plantUnit(next.target, 'serde', A);
      assert.equal((await seed(alone)).debug.donor, next.worktree);
    } finally {
      lock.release();
    }
  });

  it('gives two worktrees that start at once a whole folder each', async () => {
    repository = plantRepository(LOCK);
    const donor = plantDonor('donor');
    for (const name of ['serde', 'tauri']) plantUnit(donor.target, name, A);
    const both = [repository.worktree('left'), repository.worktree('right')];
    const results = await Promise.all(both.map((worktree) => seed(worktree, { waitSeconds: 10 })));
    assert.deepEqual(results.map((result) => result.debug.seeded), [true, true]);
    for (const worktree of both) assert.deepEqual(readdirSync(build(worktree)), ['serde', 'tauri']);
  });

  it('clones the same files, times and modes by whole folders as file by file', async () => {
    repository = plantRepository(LOCK);
    const donor = plantDonor('donor');
    for (const name of ['serde', 'tauri']) plantUnit(donor.target, name, A, { daysOld: 3 });
    chmodSync(path.join(build(donor.worktree), `tauri/${A}/fingerprint/lib-tauri`), 0o755);
    const planted = ['serde', 'tauri'].flatMap((name) => ['', '/fingerprint', `/fingerprint/lib-${name}`, `/fingerprint/lib-${name}.json`, '/out', `/out/lib${name}.rlib`].map((entry) => `${name}/${A}${entry}`));
    const list = (folder) => planted.map((name) => {
      const entry = statSync(path.join(folder, name));
      return [name, entry.mode, ...(entry.isFile() ? [entry.mtimeMs, entry.size] : [])];
    });
    for (const [folder, perl] of [['whole', '/usr/bin/perl'], ['each', '/no/perl/here'], ['refused', '/usr/bin/false']]) {
      const into = path.join(repository.main, folder);
      mkdirSync(into);
      assert.equal(await clonePackages(build(donor.worktree), ['serde', 'tauri'], into, 10_000, perl), true, folder);
      assert.deepEqual(list(into), list(build(donor.worktree)), folder);
      const old = [`serde/${A}`, `tauri/${A}`].map((unit) => path.join(into, unit));
      assert.deepEqual(unusedUnits(into, Date.now() - 24 * 60 * 60 * 1000), old, `${folder}: a clone of an old unit is as old`);
    }
  });

  it('leaves nothing behind when the clone does not finish', async () => {
    repository = plantRepository(LOCK);
    const donor = plantDonor('donor');
    for (let unit = 0; unit < 300; unit += 1) plantUnit(donor.target, 'serde', unit.toString(16).padStart(16, '0'));
    const fresh = repository.worktree('fresh');
    assert.match((await seed(fresh, { limitMs: 1 })).debug.reason, /did not finish/);
    assert.equal(existsSync(path.join(fresh, 'src-tauri/target')), false);
    assert.deepEqual(leftovers(fresh), []);
  });

  it('keeps a build folder that is already there as it is', async () => {
    repository = plantRepository(LOCK);
    plantUnit(plantDonor('donor').target, 'serde', A);
    const fresh = repository.worktree('fresh');
    put(fresh, 'src-tauri/target/debug/mine', 'kept');
    assert.match((await seed(fresh)).debug.reason, /exists/);
    assert.deepEqual(readdirSync(path.join(fresh, 'src-tauri/target/debug')), ['mine']);
  });
});

describe('seeding each profile on its own', onMac, () => {
  /** A donor with `serde` built for both profiles, and one release unit whose output names its folder. */
  function plantBothProfiles() {
    repository = plantRepository(LOCK);
    const donor = plantDonor('donor', { profiles: ['debug', 'release'] });
    for (const profile of ['debug', 'release']) plantUnit(donor.target, 'serde', A, { profile });
    plantUnit(donor.target, 'tauri', B, {
      profile: 'release',
      files: { 'run/root-output': `${donor.target}/release/build/tauri/${B}/out`, 'out/paths': `${donor.target}/release/x.toml` },
    });
    return donor;
  }

  it('clones the release units a donor has, by the same rules as debug', async () => {
    const donor = plantBothProfiles();
    const fresh = repository.worktree('fresh');
    const result = await seed(fresh);
    assert.deepEqual(result.release, { seeded: true, donor: donor.worktree, packages: 2 });
    assert.deepEqual(readdirSync(build(fresh, 'release')), ['serde', 'tauri']);
    assert.deepEqual(readdirSync(path.join(build(fresh, 'release'), 'tauri')), [], 'the unit naming its folder is dropped');
    assert.match(readFileSync(path.join(build(fresh, 'release'), `serde/${A}/out/libserde.rlib`), 'utf8'), /for release$/);
    assert.equal(result.debug.seeded, true);
    assert.deepEqual(leftovers(fresh), []);
  });

  it('seeds release when debug is already there, and debug when release is', async () => {
    plantBothProfiles();
    const withDebug = repository.worktree('with-debug');
    put(withDebug, 'src-tauri/target/debug/mine', 'kept');
    const first = await seed(withDebug);
    assert.match(first.debug.reason, /target\/debug exists/);
    assert.equal(first.release.seeded, true);
    assert.deepEqual(readdirSync(path.join(withDebug, 'src-tauri/target/debug')), ['mine']);
    const withRelease = repository.worktree('with-release');
    put(withRelease, 'src-tauri/target/release/mine', 'kept');
    const second = await seed(withRelease);
    assert.match(second.release.reason, /target\/release exists/);
    assert.equal(second.debug.seeded, true);
    assert.deepEqual(readdirSync(path.join(withRelease, 'src-tauri/target/release')), ['mine']);
  });

  it('seeds release while a build holds the donor\'s debug folder', async () => {
    const donor = plantBothProfiles();
    const lock = holdLock(path.join(donor.target, 'debug/.cargo-build-lock'), { wait: false });
    assert.equal(await lock.ready, true);
    try {
      const result = await seed(repository.worktree('fresh'));
      assert.match(result.debug.reason, /build is running/);
      assert.equal(result.release.seeded, true);
    } finally {
      lock.release();
    }
  });
});

describe('the post-checkout hook', onMac, () => {
  const SOURCE = path.resolve(import.meta.dirname, '../..');
  /** The hook and what the script imports, committed in the fixture so a new worktree carries them. */
  const CARRIED = [
    '.githooks/post-checkout', 'scripts/worktrees/seed-rust-crates.mjs', 'scripts/worktrees/build-folder.mjs', 'scripts/lib/heavy-slots.mjs', 'scripts/lib/heavy-queue.mjs', 'scripts/lib/build-jobs.mjs',
    'scripts/landing/bundle-branches.mjs', 'scripts/packaging/rust-mcp-program.mjs', 'scripts/lib/packaging/mcp-binary.mjs',
  ];
  function carryHook() {
    repository = plantRepository(LOCK);
    plantUnit(plantDonor('donor').target, 'serde', A);
    for (const file of CARRIED) cpSync(path.join(SOURCE, file), path.join(repository.main, file), { recursive: true });
    git(repository.main, 'add', '.');
    git(repository.main, 'commit', '-qm', 'hook');
    git(repository.main, 'config', 'core.hooksPath', '.githooks');
  }

  it('seeds what git worktree add makes, and not a later branch switch', () => {
    carryHook();
    const fresh = repository.worktree('fresh');
    assert.deepEqual(readdirSync(build(fresh)), ['serde']);
    rmSync(path.join(fresh, 'src-tauri/target'), { recursive: true });
    git(fresh, 'switch', '-q', '-c', 'topic');
    assert.equal(existsSync(path.join(fresh, 'src-tauri/target')), false);
  });

  it('never fails the checkout', () => {
    carryHook();
    put(repository.main, 'scripts/worktrees/build-folder.mjs', 'throw new Error("broken");');
    git(repository.main, 'commit', '-qam', 'break the script');
    assert.equal(existsSync(path.join(repository.worktree('fresh'), '.git')), true);
  });
});
