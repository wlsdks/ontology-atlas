import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { watch } from 'node:fs/promises';
import { getPriority, tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  acquireSlot, commandName, heavyCommandLine, leasePlan, listHolders, measuresTime, runHeavy, shareOfMachine, slotCount,
  whoLines,
} from './heavy-slots.mjs';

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

describe('how many slots', () => {
  it('gives one slot per eight cores, at least one, and takes a positive override', () => {
    assert.equal(slotCount({}), 1);
    assert.equal(slotCount({ ATLAS_HEAVY_SLOTS: '5' }), 5);
    for (const bad of ['0', '-2', 'many', '']) assert.equal(slotCount({ ATLAS_HEAVY_SLOTS: bad }), 1);
  });
});

describe('what one step may start at once', () => {
  it('gives every runner a third of the cores, less beside more than one other, and nextest twice that, keeps a number the caller set, and leaves CI alone', () => {
    assert.deepEqual(shareOfMachine({}, 18), { CARGO_BUILD_JOBS: '6', NEXTEST_TEST_THREADS: '12', RUST_TEST_THREADS: '6', VITEST_MAX_WORKERS: '6' });
    for (const slots of ['1', '2']) assert.equal(shareOfMachine({ ATLAS_HEAVY_SLOTS: slots }, 18).CARGO_BUILD_JOBS, '6', 'a slot alone is given no more');
    assert.equal(shareOfMachine({ ATLAS_HEAVY_SLOTS: '3' }, 18).CARGO_BUILD_JOBS, '4');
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
      assert.equal(await runHeavy({ command: `: playwright; ${lookFor(200)}`, env, out: quiet }), 0);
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
    assert.equal(measuresTime('pnpm rust:test -p map-model'), false);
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
    const lease = await acquireSlot({ directory, ...options });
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
    assert.deepEqual([first.slot, second.slot], [0, 1]);
    assert.ok(first.waitedMs < 1000);
    let seen = null;
    const third = take({ count: 2, holder: holder('cargo test'), onWait: (rows) => { seen = rows; } });
    setTimeout(() => second.release(), 600);
    const taken = await third;
    assert.equal(taken.slot, 1);
    assert.ok(taken.waitedMs >= 550, `waited ${taken.waitedMs} ms`);
    assert.deepEqual(seen.map((row) => [row.slot, row.state, row.holder.command]), [[0, 'held', 'build'], [1, 'held', 'playwright']]);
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

describe('listing holders', needsLockf, () => {
  it('lists a live holder as held and one whose process is gone as stale', () => inScratch(async ({ directory, take }) => {
    const live = await take({ count: 1, holder: holder('test:contracts') });
    const gone = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' });
    writeFileSync(path.join(directory, 'slot-1.json'), JSON.stringify({ pid: Number(gone.stdout), worktree: 'old', command: 'build', startedAt: new Date().toISOString() }));
    const rows = listHolders({ directory });
    assert.deepEqual(rows.map((row) => [row.slot, row.state, row.holder?.worktree]), [[0, 'held', 'wt'], [1, 'stale', 'old']]);
    const lines = whoLines(rows, { count: 1, directory });
    assert.match(lines[0], /1 of 1 heavy slots held/);
    assert.match(lines[1], /slot 0: held by test:contracts in wt \(pid \d+, \d+s\)/);
    assert.match(lines[2], /slot 1: stale by build in old .*process gone/);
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
        const command = `[ -e '${path.join(directory, 'slot-0.json')}' ] && exit 9; exit 4`;
        const code = await runHeavy({ command, env: leasing(directory, extra), out: quiet, lockf: () => true });
        assert.equal(code, 4);
      }
    } finally {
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

  it('with N slots, the N+1st of N+1 runs started together waits and says for how long', needsLockf, async () => {
    const directory = scratch();
    const slots = 2;
    // The holders keep their slots until a run says it waits, then for the second a wait worth saying takes.
    const go = path.join(directory, 'go');
    const hold = `until [ -e '${go}' ]; do sleep 0.1; done; sleep 1`;
    try {
      const runs = Array.from({ length: slots + 1 }, () => new Promise((resolve) => {
        const child = spawn(process.execPath, [SELF, 'run', '--name', 'probe', '--', hold], {
          env: leasing(directory, { ATLAS_HEAVY_SLOTS: String(slots) }), stdio: ['ignore', 'pipe', 'inherit'],
        });
        let text = '';
        child.stdout.on('data', (chunk) => {
          text += chunk;
          if (text.includes('waits for one')) writeFileSync(go, '');
        });
        child.on('exit', (code) => resolve({ code, text }));
      }));
      const results = await Promise.all(runs);
      assert.deepEqual(results.map((result) => result.code), Array(slots + 1).fill(0));
      const waited = results.filter((result) => /waited \d+\.\ds for a heavy slot; probe runs in slot \d of 2/.test(result.text));
      assert.equal(waited.length, 1, results.map((result) => result.text).join('\n---\n'));
      assert.match(waited[0].text, /all 2 heavy slots are taken.*; probe waits for one/);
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
    assert.equal(await runHeavy({ command: 'true', name: 'probe', env: leasing(directory, { ATLAS_HEAVY_SLOTS: '2' }), out }), 0);
    assert.match(text, /all 2 heavy slots are taken \(build in wt; playwright in wt\); probe waits for one/);
  }));
});

describe('the checks runner', () => {
  it('puts only slow steps in a slot, under their own name, and leaves the rest as written', async () => {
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
    assert.deepEqual(leased.slice(0, 2), commands.slice(0, 2));
    assert.equal(leased[2], heavyCommandLine('pnpm build'));
    assert.equal(leased[3], heavyCommandLine('cargo test -p vault-document'));
    assert.match(leased[3], /'run' '--name' 'cargo test' '--' 'cargo test -p vault-document'$/);
    assert.equal(leased[4], heavyCommandLine('pnpm rust:test -p vault-index'), 'its wait would be taken for a hang inside the watch');
  });
});
