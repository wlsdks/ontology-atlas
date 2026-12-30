import assert from 'node:assert/strict';
import { existsSync, mkdirSync, rmSync, utimesSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';

import { holdLock } from '../lib/heavy-slots.mjs';
import { unusedUnits } from './build-folder.mjs';
import { git, lockFile, plantRepository, plantTarget, plantUnit, put } from './fixture-target.mjs';
import { pruneBuildOutput } from './prune-build-output.mjs';

const onMac = { skip: process.platform !== 'darwin' && 'the lock is taken with lockf, which is macOS\'s' };
const OLD = 30;
const unit = (digit) => digit.repeat(16);
for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name];

let repository;
afterEach(() => { if (repository) rmSync(repository.scratch, { recursive: true, force: true }); repository = null; });

async function prune(...args) {
  const lines = [];
  await pruneBuildOutput(args, { cwd: repository.main, io: { log: (line) => lines.push(line) } });
  return lines;
}

describe('which units nothing needs', () => {
  it('keeps what was built lately and everything below it, whatever its age', () => {
    repository = plantRepository(lockFile('serde@1.0.0'));
    const target = plantTarget(repository.main);
    // Hashes past 2^53, as Cargo writes them: read as numbers, these two would be one.
    const [deep, near] = [12345678901234567890n, 12345678901234567891n];
    plantUnit(target, 'serde_core', unit('1'), { hash: deep, daysOld: OLD });
    plantUnit(target, 'serde', unit('2'), { hash: 3n, uses: [deep], daysOld: OLD });
    plantUnit(target, 'our-crate', unit('3'), { hash: 4n, uses: [3n], daysOld: 1 });
    const unused = [
      plantUnit(target, 'serde_core', unit('4'), { hash: near, daysOld: OLD }),
      plantUnit(target, 'serde', unit('5'), { hash: 6n, uses: [near], daysOld: OLD }),
    ];
    const build = path.join(target, 'debug/build');
    assert.deepEqual(unusedUnits(build, Date.now() - 7 * 864e5).sort(), unused.sort());
    assert.deepEqual(unusedUnits(build, Date.now() - 60 * 864e5), []);
  });
});

describe('worktrees:prune-builds', () => {
  function plantStale() {
    repository = plantRepository(lockFile('serde@1.0.0'));
    const used = repository.worktree('used');
    const target = plantTarget(used);
    const stale = plantUnit(target, 'serde', unit('a'), { hash: 1n, daysOld: OLD });
    const fresh = plantUnit(target, 'serde', unit('b'), { hash: 2n });
    const session = path.join(target, 'debug/incremental/our_crate-1');
    mkdirSync(session, { recursive: true });
    utimesSync(session, new Date(0), new Date(0));
    return { used, target, stale, fresh, session };
  }

  it('only lists until it is told to apply', onMac, async () => {
    const { stale, fresh, session } = plantStale();
    assert.match((await prune()).join('\n'), /would remove .*used \(debug\): 2 folders/);
    assert.deepEqual([stale, fresh, session].map(existsSync), [true, true, true]);
    assert.match((await prune('--apply')).join('\n'), /removed .*used \(debug\): 2 folders/);
    assert.deepEqual([stale, fresh, session].map(existsSync), [false, true, false]);
  });

  it('skips a folder a build holds', onMac, async () => {
    const { target, stale } = plantStale();
    const lock = holdLock(path.join(target, 'debug/.cargo-lock'), { wait: false });
    assert.equal(await lock.ready, true);
    try {
      assert.match((await prune('--apply')).join('\n'), /skipped, a build is running there/);
      assert.equal(existsSync(stale), true);
    } finally {
      lock.release();
    }
  });

  it('clears a folder that was cloned and never built in, which has no lock file', onMac, async () => {
    const { target, stale, fresh } = plantStale();
    for (const name of ['.cargo-lock', '.cargo-build-lock']) rmSync(path.join(target, 'debug', name));
    assert.match((await prune('--apply')).join('\n'), /^removed /m);
    assert.deepEqual([stale, fresh].map(existsSync), [false, true]);
  });

  it('takes only the build output of a folder Git no longer lists, and no worktree but the named one', onMac, async () => {
    const { used, stale } = plantStale();
    const gone = repository.worktree('gone');
    plantUnit(plantTarget(gone), 'serde', unit('a'));
    const work = put(gone, 'notes.md', 'not committed');
    rmSync(path.join(repository.main, '.git/worktrees/gone'), { recursive: true });
    const seeding = path.join(repository.main, '.git/worktrees/used/atlas-target-seed-x');
    mkdirSync(seeding);
    assert.match((await prune(`--only=${gone}`)).join('\n'), /gone: 1 folder, .*no longer lists/);
    await prune(`--only=${gone}`, '--apply');
    assert.equal(existsSync(path.join(gone, 'src-tauri/target')), false);
    assert.deepEqual([work, stale, seeding].map(existsSync), [true, true, true]);
    utimesSync(seeding, new Date(0), new Date(0));
    await prune('--apply');
    assert.deepEqual([seeding, stale].map(existsSync), [false, false]);
    assert.equal(git(used, 'status', '--porcelain'), '');
  });

  it('refuses an argument it does not know', async () => {
    repository = plantRepository(lockFile('serde@1.0.0'));
    await assert.rejects(prune('--aply'), /unknown argument --aply/);
  });
});
