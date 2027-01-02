import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { watch } from 'node:fs/promises';
import { getPriority, tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  acquireSlot, commandName, heavyCommandLine, holdLock, leasePlan, listHolders, measuresTime, runHeavy, shareOfMachine, slotCount,
  whoLines, jobsLine } from './heavy-slots.mjs';
import { roomWatch } from './heavy-queue.mjs';

const SELF = fileURLToPath(new URL('./heavy-slots.mjs', import.meta.url));
const noLockf = spawnSync('sh', ['-c', 'command -v lockf'], { stdio: 'ignore' }).status !== 0;
const needsLockf = { skip: noLockf && 'lockf is missing here; runs take commands at once' };

function scratch() {
  return mkdtempSync(path.join(tmpdir(), 'heavy-slots-test-'));
}

const holder = (command) => ({ pid: process.pid, worktree: 'wt', command });
const quiet = { write() {} };
// Leasing env: no CI and no held marker, whatever the machine running the tests sets.
const leasing = (directory, extra = {}) => ({ PATH: process.env.PATH, HOME: process.env.HOME, ATLAS_HEAVY_SLOTS_DIR: directory, ...extra });

describe('how many places', () => {
  it('gives six places, and takes a positive override', () => {
    assert.equal(slotCount({}), 6);
    assert.equal(slotCount({ ATLAS_HEAVY_SLOTS: '5' }), 5);
    for (const bad of ['0', '-2', 'many', '']) assert.equal(slotCount({ ATLAS_HEAVY_SLOTS: bad }), 6);
  });
});

describe('what one step may start at once', () => {
  it('gives every runner a third of the cores, less where more than three places are asked for, and nextest twice that, keeps a number the caller set, and leaves CI alone', () => {
    assert.deepEqual(shareOfMachine({}, 18), { CARGO_BUILD_JOBS: '6', NEXTEST_TEST_THREADS: '12', RUST_TEST_THREADS: '6', VITEST_MAX_WORKERS: '6' });
    for (const slots of ['1', '3']) assert.equal(shareOfMachine({ ATLAS_HEAVY_SLOTS: slots }, 18).CARGO_BUILD_JOBS, '6', 'a place alone is given no more');
    assert.equal(shareOfMachine({ ATLAS_HEAVY_SLOTS: '4' }, 18).CARGO_BUILD_JOBS, '4');
    assert.equal(shareOfMachine({ ATLAS_HEAVY_SLOTS: '40' }, 18).CARGO_BUILD_JOBS, '2');
    assert.equal(shareOfMachine({ CARGO_BUILD_JOBS: '4' }, 18).CARGO_BUILD_JOBS, undefined);
    assert.deepEqual(shareOfMachine({ CI: 'true' }, 18), {});
  });

  it('hands the share to the step and lowers its priority, except for a step that measures time', { skip: needsLockf.skip || (process.platform === 'win32' && 'no priorities') }, async () => {
    const directory = scratch();
    const seen = path.join(directory, 'seen');
    const own = getPriority();
    // The step has begun by the time its priority is set, so it looks until that is another, for a while.
    const lookFor = (ms) => `node -e "const until = Date.now() + ${ms}; const now = () => require('os').getPriority(); (function look() { if (now() === ${own} && Date.now() < until) return setTimeout(look, 10); require('fs').writeFileSync('${seen}', process.env.CARGO_BUILD_JOBS + ' ' + now()); })()"`;
    try {
      const env = leasing(directory, { ATLAS_HEAVY_SLOTS: '1' });
      const share = shareOfMachine(env).CARGO_BUILD_JOBS;
      assert.equal(await runHeavy({ command: lookFor(10_000), env, out: quiet }), 0);
      assert.equal(readFileSync(seen, 'utf8'), `${share} ${Math.max(own, 10)}`);
      assert.equal(await runHeavy({ command: `: playwright ; ${lookFor(200)}`, env, out: quiet }), 0);
      assert.equal(readFileSync(seen, 'utf8'), `${share} ${own}`);
      assert.equal(getPriority(), own);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  });

  it('gives the push hook\'s lanes the same share, since they run at once', { skip: process.platform === 'win32' && 'a POSIX hook' }, () => {
    const hook = readFileSync(path.join(path.dirname(SELF), '..', '..', '.githooks', 'pre-push'), 'utf8');
    const line = hook.split('\n').find((text) => /^eval .*heavy-slots\.mjs share/.test(text));
    assert.ok(line, 'the push hook evaluates the share');
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(CI|CARGO_BUILD_JOBS|NEXTEST_TEST_THREADS|RUST_TEST_THREADS|VITEST_MAX_WORKERS)$/.test(name)));
    const shown = spawnSync('sh', ['-c', `${line}\necho "$VITEST_MAX_WORKERS $CARGO_BUILD_JOBS"`], { cwd: path.join(path.dirname(SELF), '..', '..'), env, encoding: 'utf8' });
    const share = shareOfMachine(env);
    assert.equal(shown.stdout.trim(), `${share.VITEST_MAX_WORKERS} ${share.CARGO_BUILD_JOBS}`);
  });

  it('counts browser and timing steps as measuring', () => {
    assert.equal(measuresTime('PLAYWRIGHT_STATIC=1 pnpm exec playwright test a.spec.ts'), true);
    assert.equal(measuresTime('pnpm exec vitest run src/a.perf.test.ts'), true);
    for (const timed of ['node scripts/perf/perf-app-open.mjs --files=2000', 'pnpm perf:graph', 'node scripts/ci/run-playwright-ci.mjs']) assert.equal(measuresTime(timed), true, timed);
    for (const plain of ['pnpm rust:test -p map-model', 'node --test scripts/ci/run-playwright-ci.test.mjs', 'pnpm exec vitest run tests/contract/perf-budgets.contract.test.ts']) assert.equal(measuresTime(plain), false, plain);
  });
});

describe('whether a run takes a slot', () => {
  const lockf = () => true;
  it('never waits under CI, nor under a caller that already holds a slot, nor without lockf', () => {
    assert.deepEqual(leasePlan({ CI: 'true' }, { lockf }), { lease: false, reason: 'ci' });
    assert.deepEqual(leasePlan({ ATLAS_HEAVY_LOCK_HELD: '1' }, { lockf }), { lease: false, reason: 'held' });
    assert.deepEqual(leasePlan({}, { lockf: () => false }), { lease: false, reason: 'no-lockf' });
    assert.deepEqual(leasePlan({}, { lockf }), { lease: true, reason: 'lease' });
  });
});

describe('the name a holder file records', () => {
  it('keeps script and program names and drops arguments, paths and variables', () => {
    assert.equal(commandName('pnpm test:contracts'), 'test:contracts');
    assert.equal(commandName('pnpm build:unless-built && PLAYWRIGHT_STATIC=1 pnpm exec playwright test e2e/a.spec.ts e2e/b.spec.ts'), 'build:unless-built + playwright');
    assert.equal(commandName('cargo +stable test --manifest-path src-tauri/Cargo.toml -p vault-document'), 'cargo test');
    assert.equal(commandName('node /Users/someone/checkout/scripts/packaging/build-mcp-binary.mjs --release'), 'node build-mcp-binary.mjs');
    assert.equal(commandName('/usr/local/bin/make all'), 'make');
    assert.equal(commandName(''), 'command');
  });
});

/** Runs `body` in a fresh slot folder; every lease it took is released even when an assertion fails. */
async function inScratch(body) {
  const directory = scratch();
  const leases = [];
  const take = async (options) => {
    const lease = await acquireSlot({ directory, room: () => true, ...options });
    leases.push(lease);
    return lease;
  };
  try {
    await body({ directory, take });
  } finally {
    for (const lease of leases) lease.release();
    rmSync(directory, { recursive: true, force: true });
  }
}

describe('taking slots', needsLockf, () => {
  it('takes free slots in order, then waits for the first one released and says who held them', () => inScratch(async ({ directory, take }) => {
    const first = await take({ count: 2, holder: holder('build') });
    const second = await take({ count: 2, holder: holder('playwright') });
    assert.deepEqual([first.slot, second.slot], [1, 2]);
    assert.ok(first.waitedMs < 1000);
    let seen = null;
    const third = take({ count: 2, holder: holder('cargo test'), onWait: (rows) => { seen = rows; } });
    setTimeout(() => second.release(), 600);
    const taken = await third;
    assert.equal(taken.slot, 2);
    assert.ok(taken.waitedMs >= 550, `waited ${taken.waitedMs} ms`);
    assert.deepEqual(seen.map((row) => [row.slot, row.state, row.holder.command]), [[1, 'held', 'build'], [2, 'held', 'playwright']]);
    first.release();
    taken.release();
    assert.deepEqual(readdirSync(directory).filter((name) => name.endsWith('.json')), []);
  }));

  it('gives up after the wait bound without a slot', () => inScratch(async ({ take }) => {
    await take({ count: 1, holder: holder('build') });
    const late = await take({ count: 1, holder: holder('build'), waitMs: 200 });
    assert.equal(late.slot, null);
  }));
});

describe('who goes next', needsLockf, () => {
  /** Starts what should wait, and resolves once it says that it does, with the promise of its turn in `turn`. */
  const startsToWait = (start) => new Promise((resolve, reject) => {
    let waits = false;
    const turn = start(() => { waits = true; resolve({ turn }); });
    turn.then(() => { if (!waits) reject(new Error('it did not wait')); }, reject);
  });
  const waitsForAPlace = (take, options) => startsToWait((onWait) => take({ ...options, onWait }));

  it('lets waiters in by when they came', () => inScratch(async ({ take }) => {
    const first = await take({ count: 1, holder: holder('build') });
    const order = [];
    const turns = [];
    for (const name of ['a', 'b', 'c']) {
      const { turn } = await waitsForAPlace(take, { count: 1, holder: holder(name) });
      turns.push(turn.then((lease) => { order.push(name); lease.release(); }));
    }
    first.release();
    await Promise.all(turns);
    assert.deepEqual(order, ['a', 'b', 'c']);
  }));

  it('is not held up by a waiter that died', () => inScratch(async ({ directory, take }) => {
    mkdirSync(path.join(directory, 'line-steps'), { recursive: true });
    const gone = spawnSync('true').pid;
    writeFileSync(path.join(directory, 'line-steps', `000000000000001-${gone}-000001`), '');
    assert.equal((await take({ count: 1, holder: holder('a'), waitMs: 2000 })).slot, 1);
  }));

  it('is not held up by a dead step or waiter whose process number is in use again', () => inScratch(async ({ directory, take }) => {
    writeFileSync(path.join(directory, 'slot-2.json'), JSON.stringify({ ...holder('playwright'), alone: true, needs: 6, startedAt: new Date().toISOString() }));
    const line = path.join(directory, 'line-steps');
    mkdirSync(line, { recursive: true });
    const left = path.join(line, `000000000000001-${process.pid}-000001`);
    writeFileSync(left, '');
    utimesSync(left, 1, 1);
    assert.equal((await take({ holder: holder('a'), waitMs: 2000 })).slot, 1);
  }));

  it('keeps the place of a waiter that still looks', () => inScratch(async ({ directory, take }) => {
    await take({ count: 1, holder: holder('a') });
    await waitsForAPlace(take, { count: 1, holder: holder('b') });
    const line = path.join(directory, 'line-steps');
    const ticket = path.join(line, readdirSync(line)[0]);
    utimesSync(ticket, 1, 1);
    for await (const _ of watch(line, { signal: AbortSignal.timeout(5000) })) if (statSync(ticket).mtimeMs > 1000) break;
  }));

  it('lets nobody choose a place while another does', () => inScratch(async ({ directory, take }) => {
    const choosing = holdLock(path.join(directory, 'line-steps.lock'), { wait: false });
    await choosing.ready;
    const { turn } = await waitsForAPlace(take, { holder: holder('a') });
    choosing.release();
    assert.equal((await turn).slot, 1);
  }));

  it('starts nothing beside others where one place is asked for, whoever has the others', () => inScratch(async ({ take }) => {
    const beside = [await take({ holder: holder('a') }), await take({ holder: holder('b') })];
    beside[0].release();
    const { turn } = await waitsForAPlace(take, { count: 1, holder: holder('c') });
    beside[1].release();
    assert.equal((await turn).slot, 1);
  }));

  it('starts a second step only once there is room, and the first always', () => inScratch(async ({ take }) => {
    let room = false;
    assert.equal((await take({ holder: holder('a'), room: () => room })).slot, 1);
    const { turn } = await waitsForAPlace(take, { holder: holder('b'), room: () => room });
    room = true;
    assert.equal((await turn).slot, 2);
  }));

  it('runs a step that measures time with no other', () => inScratch(async ({ take }) => {
    const beside = await take({ holder: holder('a') });
    const { turn: perf } = await waitsForAPlace(take, { holder: holder('perf'), alone: true });
    beside.release();
    const alone = await perf;
    const { turn: next } = await waitsForAPlace(take, { holder: holder('b') });
    alone.release();
    assert.equal((await next).slot, 1);
  }));

  it('asks for room beside the whole step of an older checkout too', () => inScratch(async ({ directory, take }) => {
    const older = holdLock(path.join(directory, 'slot-0.lock'), { wait: false });
    await older.ready;
    writeFileSync(path.join(directory, 'slot-0.json'), JSON.stringify(holder('cargo test')));
    const asked = [];
    await take({ holder: holder('a'), room: (needs, beside) => { asked.push(beside.length); return true; } });
    older.release();
    assert.deepEqual(asked, [1]);
  }));

  it('goes on beside the whole step of an older checkout, but not beside one that measures time', () => inScratch(async ({ directory, take }) => {
    const older = holdLock(path.join(directory, 'slot-0.lock'), { wait: false });
    await older.ready;
    const says = (command) => writeFileSync(path.join(directory, 'slot-0.json'), JSON.stringify(holder(command)));
    says('cargo test');
    const beside = await take({ holder: holder('a') });
    assert.equal(beside.slot, 1);
    says('playwright');
    const { turn } = await waitsForAPlace(take, { holder: holder('b') });
    const { turn: alone } = await waitsForAPlace(take, { holder: holder('perf'), alone: true });
    older.release();
    (await turn).release();
    beside.release();
    assert.equal((await alone).slot, 0);
  }));

  it('asks for a new pool of jobs where no other is at work, or where one was killed', () => inScratch(async ({ directory, take }) => {
    const told = [];
    const onTaken = ({ needsNewPool }) => told.push(needsNewPool);
    const takes = (name) => take({ holder: holder(name), onTaken });
    const one = await takes('a');
    const two = await takes('b');
    writeFileSync(path.join(directory, 'slot-3.json'), JSON.stringify(holder('killed')));
    const four = await takes('c');
    await takes('d');
    assert.deepEqual(told, [true, false, true, false]);
    for (const lease of [one, two, four]) lease.release();
  }));
});

describe('room for one more', () => {
  /** A computer of 18 cores where each look is a second after the last. */
  const watch = (busy, memory = 80) => {
    let at = 0;
    return roomWatch({ cores: 18, memory: () => memory, now: () => at * 1000, read: () => { at += 1; return { used: busy * at, all: 18 * at }; } });
  };
  const shown = { needs: 6, startedAt: -60_000 };
  it('keeps a sixth of the computer free, and a quarter of its memory', () => {
    for (const [busy, needs, memory, expected] of [[13, 2, 80, true], [14, 2, 80, false], [9, 6, 80, true], [10, 6, 80, false], [2, 2, 10, false]]) {
      assert.equal(watch(busy, memory)(needs, [shown]), expected, `${needs} more beside ${busy}, ${memory}% of the memory left`);
    }
  });
  it('counts a step that just started by what it needs, until the computer shows it', () => {
    assert.equal(watch(8)(2, [shown]), true);
    assert.equal(watch(8)(2, [{ needs: 6, startedAt: 1900 }]), false);
  });
});

describe('listing holders', needsLockf, () => {
  it('says how many compile jobs are free beside the compilers at work', () => {
    assert.match(jobsLine({ free: 0, of: 5, compilers: 1 }), /0 of 5 shared compile jobs free, 1 compiler at work/);
  });

  it('lists a live holder as held and one whose process is gone as stale', () => inScratch(async ({ directory, take }) => {
    const live = await take({ count: 1, holder: holder('test:contracts') });
    const gone = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' });
    writeFileSync(path.join(directory, 'slot-2.json'), JSON.stringify({ pid: Number(gone.stdout), worktree: 'old', command: 'build', startedAt: new Date().toISOString() }));
    const rows = listHolders({ directory });
    assert.deepEqual(rows.map((row) => [row.slot, row.state, row.holder?.worktree]), [[1, 'held', 'wt'], [2, 'stale', 'old']]);
    const lines = whoLines(rows, { count: 1, directory });
    assert.match(lines[0], /1 of 1 places taken/);
    assert.match(lines[1], /place 1: held by test:contracts in wt \(pid \d+, \d+s\)/);
    assert.match(lines[2], /place 2: stale by build in old .*process gone/);
    live.release();
    assert.deepEqual(listHolders({ directory }).map((row) => row.state), ['free', 'stale']);
  }));

  it('calls a holder whose lock is free stale even when its process lives', () => inScratch(({ directory }) => {
    writeFileSync(path.join(directory, 'slot-0.json'), JSON.stringify({ pid: process.pid, worktree: 'wt', command: 'build', startedAt: new Date().toISOString() }));
    assert.deepEqual(listHolders({ directory }).map((row) => row.state), ['stale']);
    assert.match(whoLines(listHolders({ directory }), { count: 1, directory })[1], /its lock is free/);
  }));
});

describe('running a heavy command', () => {
  it('runs at once under CI and under a holding caller, writing no holder', async () => {
    const directory = scratch();
    try {
      for (const extra of [{ CI: 'true' }, { ATLAS_HEAVY_LOCK_HELD: '1' }]) {
        const command = `[ -e '${path.join(directory, 'slot-1.json')}' ] && exit 9; exit 4`;
        const code = await runHeavy({ command, env: leasing(directory, extra), out: quiet, lockf: () => true });
        assert.equal(code, 4);
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('leaves word of a step that was stopped or fell silent, so that the next one makes the pool of jobs anew', needsLockf, async () => {
    const directory = scratch();
    let beside;
    try {
      const env = leasing(directory);
      beside = await acquireSlot({ directory, count: 6, holder: { pid: process.pid, worktree: 'wt', command: 'beside', startedAt: new Date().toISOString() }, room: () => true });
      // A build that is killed has taken every token.
      const takesAll = `cat < ${path.join(directory, 'build-jobs')} & sleep 0.3; kill %1;`;
      for (const code of [124, 143]) {
        assert.equal(await runHeavy({ command: `${takesAll} exit ${code}`, env, out: quiet, room: () => true }), code);
        const counted = path.join(directory, `counted-${code}`);
        const counts = `node -e "const fs = require('fs'); const pipe = fs.openSync('${path.join(directory, 'build-jobs')}', fs.constants.O_RDWR | fs.constants.O_NONBLOCK); fs.writeFileSync('${counted}', String(fs.readSync(pipe, Buffer.alloc(99))))"`;
        assert.equal(await runHeavy({ command: counts, env, out: quiet, room: () => true }), 0);
        assert.equal(readFileSync(counted, 'utf8'), String(shareOfMachine(env).CARGO_BUILD_JOBS - 1), `after ${code}`);
        rmSync(path.join(directory, 'build-jobs'), { force: true });
      }
    } finally {
      beside?.release();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('passes a held slot to the command, so a nested heavy run inside the last slot never deadlocks', needsLockf, async () => {
    const directory = scratch();
    const marker = path.join(directory, 'nested');
    try {
      const nested = heavyCommandLine(`echo "$ATLAS_HEAVY_LOCK_HELD" > ${marker}`, 'inner');
      const code = await runHeavy({ command: nested, name: 'outer', env: leasing(directory, { ATLAS_HEAVY_SLOTS: '1', ATLAS_HEAVY_WAIT_SECONDS: '5' }), out: quiet });
      assert.equal(code, 0);
      assert.equal(readFileSync(marker, 'utf8').trim(), '1');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('with one place, the second of two runs started together waits and says for how long', needsLockf, async () => {
    const directory = scratch();
    // The holder keeps its place until the other run says it waits, then for the second a wait worth saying takes.
    const go = path.join(directory, 'go');
    const hold = `until [ -e '${go}' ]; do sleep 0.1; done; sleep 1`;
    try {
      const results = await Promise.all([1, 2].map(() => new Promise((resolve) => {
        const child = spawn(process.execPath, [SELF, 'run', '--name', 'probe', '--', hold], {
          env: leasing(directory, { ATLAS_HEAVY_SLOTS: '1' }), stdio: ['ignore', 'pipe', 'inherit'],
        });
        let text = '';
        child.stdout.on('data', (chunk) => {
          text += chunk;
          if (text.includes('waits for room')) writeFileSync(go, '');
        });
        child.on('exit', (code) => resolve({ code, text }));
      })));
      assert.deepEqual(results.map((result) => result.code), [0, 0]);
      const waited = results.filter((result) => /waited \d+\.\ds for a place; probe runs in place 1 of 1/.test(result.text));
      assert.equal(waited.length, 1, results.map((result) => result.text).join('\n---\n'));
      assert.match(waited[0].text, /probe waits for room beside probe in /);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('ends every program of a stopped step before it gives the slot back', needsLockf, () => inScratch(async ({ directory }) => {
    const started = path.join(directory, 'started');
    // The grandchild takes a moment to end, as a compiler does; its shell is gone long before.
    const step = `(trap 'sleep 0.5; exit 0' TERM; echo > '${started}'; while :; do sleep 0.1; done) & wait`;
    const run = spawn(process.execPath, [SELF, 'run', '--name', 'probe', '--', step], { env: leasing(directory), stdio: 'ignore' });
    const ended = new Promise((resolve) => { run.on('exit', resolve); });
    for await (const { filename } of watch(directory)) if (filename === 'started') break;
    run.kill('SIGTERM');
    await ended;
    const left = spawnSync('pgrep', ['-f', started], { encoding: 'utf8' }).stdout.trim();
    assert.equal(left, '', 'a program of the stopped step still runs');
  }));

  it('runs one text as a shell command, and several words as a program with its arguments', () => {
    const said = (...words) => spawnSync(process.execPath, [SELF, 'run', '--', ...words], { env: { ...process.env, CI: '1' }, encoding: 'utf8' }).stdout;
    assert.equal(said('echo one; echo two'), 'one\ntwo\n');
    assert.equal(said('echo', 'test(a) + test(b)'), 'test(a) + test(b)\n');
  });

  it('names every holder that has said who it is to the run that waits', needsLockf, () => inScratch(async ({ directory, take }) => {
    const build = await take({ count: 2, holder: holder('build') });
    await take({ count: 2, holder: holder('playwright') });
    let text = '';
    const out = { write(line) { text += line; build.release(); } };
    assert.equal(await runHeavy({ command: 'true', name: 'probe', env: leasing(directory, { ATLAS_HEAVY_SLOTS: '2' }), out, room: () => true }), 0);
    assert.match(text, /probe waits for room beside build in wt; playwright in wt\./);
  }));
});

describe('the checks runner', () => {
  it('puts the steps that use many cores in a slot, under their own name, and leaves the rest as written', async () => {
    const { runFocusedChecks } = await import('../ci/suggest-focused-checks.mjs');
    const commands = ['pnpm lint', 'pnpm exec vitest run tests/contract/a.test.ts', 'pnpm build', 'cargo test -p vault-document', 'pnpm rust:test -p vault-index'];
    const run = (heavySlots) => {
      const ran = [];
      runFocusedChecks({
        commands: commands.map((command) => ({ command })), scripts: {}, store: null, heavySlots, siteDataRefusal: () => null,
        stdout: quiet, spawn(command) { ran.push(command); return { status: 0 }; },
      });
      return ran;
    };
    assert.deepEqual(run(false), commands);
    const leased = run(true);
    assert.equal(leased[0], commands[0]);
    assert.equal(leased[1], heavyCommandLine(commands[1]));
    assert.equal(leased[2], heavyCommandLine('pnpm build'));
    assert.equal(leased[3], heavyCommandLine('cargo test -p vault-document'));
    assert.match(leased[3], /'run' '--name' 'cargo test' '--' 'cargo test -p vault-document'$/);
    assert.equal(leased[4], heavyCommandLine('pnpm rust:test -p vault-index'), 'its wait would be taken for a hang inside the watch');
  });
});
