#!/usr/bin/env node
/**
 * Takes turns on this computer's processor, across every worktree and session.
 *
 *   node scripts/lib/heavy-slots.mjs run [--name <command name>] -- <shell command, or a program and its arguments>
 *   node scripts/lib/heavy-slots.mjs who            (`pnpm heavy:who`)
 *   node scripts/lib/heavy-slots.mjs share          prints `export NAME=value` lines of `shareOfMachine`
 *
 * Two rules, since a heavy step is rarely heavy to its end:
 *
 * 1. **One Rust build at a time.** A step finds `cargo-turn/cargo` first on its PATH, which holds slot 0
 *    only while it compiles (`cargo-turn.mjs`).
 * 2. **Everything else while there is room.** At most three steps (`ATLAS_HEAVY_SLOTS`) are at work, and
 *    a further one starts once the computer, whoever uses it, has the cores and the memory for it. One
 *    step may always run. A step that measures time runs with no other.
 *
 * Who came first goes first, for both. Each place is a lock file taken through `lockf` (macOS and the
 * BSDs), held by a small process this run starts, so the operating system gives it back when the run
 * ends or dies. Beside each lock a holder file names the process, the worktree's folder name, the
 * command's name and the start time; no argument and no other path is written. `who` lists them, and
 * names a holder whose process is gone, or whose lock is free, as stale.
 *
 * A run takes the command at once, without a place, when `CI` is set (CI machines run one job), when
 * `ATLAS_HEAVY_LOCK_HELD=1` says a caller already holds one (waiting for a place its own ancestor holds
 * could never end), and where `lockf` is missing.
 *
 * `ATLAS_HEAVY_SLOTS_DIR` is the folder (default `/tmp/atlas-heavy-slots`, fixed so sessions with
 * different temporary folders meet), and `ATLAS_HEAVY_WAIT_SECONDS` how long a run waits before it runs
 * anyway (default two hours). A checkout from before 2027-01-02 holds slot 0 for a whole step; the two
 * keep out of each other's builds.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, constants, setPriority } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { inLine, processAlive, roomWatch } from './heavy-queue.mjs';

const SELF = fileURLToPath(import.meta.url);
const DEFAULT_DIRECTORY = '/tmp/atlas-heavy-slots';
const DEFAULT_WAIT_SECONDS = 7200;
const WAIT_WORTH_SAYING_MS = 1000;
const FOLDER_TELLS_MS = 60_000;
const LOCKF_BUSY = 75;
const HOLD = 'echo held; exec cat >/dev/null';
/** Says to what a build starts that the turn is taken already. */
export const IN_A_TURN = 'ATLAS_RUST_TURN_HELD';
const BUILD_SLOT = 0;
const CARGO_IN_TURN = path.join(path.dirname(SELF), 'cargo-turn');

/**
 * Heavy steps at work at once unless `ATLAS_HEAVY_SLOTS` says more; the room and the one Rust build
 * hold them back before this does. Whole steps side by side did 8-14% more work a minute on an 18-core
 * Mac while each took 2-4 times as long (`docs/DEVELOPMENT-CHECKS.md`, "Heavy slots"): those were builds.
 */
const DEFAULT_SLOTS = 3;
export function slotCount(env = process.env) {
  const asked = Number.parseInt(env.ATLAS_HEAVY_SLOTS ?? '', 10);
  return Number.isInteger(asked) && asked > 0 ? asked : DEFAULT_SLOTS;
}

/**
 * What one step may start at once, a third of the computer, and less where more steps than usual
 * are asked for: each runner would otherwise start a process per core in every slot, and the person's own programs and
 * other sessions are left the rest. On an 18-core Mac a Vitest run at 6 workers instead of 9 used
 * 6.4 cores on average instead of 8.7 and took a third longer, with the same CPU seconds
 * (2026-12-20, load 11-16), so the cap lowers the peak that spins the fans, not the work. A number
 * the caller set stays; CI has the whole machine.
 *
 * nextest starts twice as many: each of its tests is a process of its own, and most of the app's wait
 * for Git, a clock or another program. Six at once kept 3 cores busy for 206 s, twelve 6 cores for
 * 107 s (2026-12-25).
 */
export function shareOfMachine(env = process.env, cores = availableParallelism()) {
  if (env.CI) return {};
  const share = Math.max(2, Math.floor(cores / Math.max(DEFAULT_SLOTS, slotCount(env))));
  const shares = { CARGO_BUILD_JOBS: share, NEXTEST_TEST_THREADS: share * 2, RUST_TEST_THREADS: share, VITEST_MAX_WORKERS: share };
  return Object.fromEntries(Object.entries(shares).filter(([name]) => !env[name]).map(([name, count]) => [name, String(count)]));
}

/** What the tests of a Rust step use, by the use of the whole computer; its build has a turn of its own. */
const RUST_TESTS_NEED = 5;
const needsOf = (command) => (/\bcargo\b|\brust:test\b/.test(command) ? RUST_TESTS_NEED : Math.floor(availableParallelism() / DEFAULT_SLOTS));

/** A browser or timing step measures frames, so it keeps the priority of ordinary work. */
export const measuresTime = (command) => /\bplaywright\b|\bperf\b/.test(command);
const YIELDING_PRIORITY = 10;

export function slotDirectory(env = process.env) {
  return env.ATLAS_HEAVY_SLOTS_DIR || DEFAULT_DIRECTORY;
}

function hasLockf() {
  return process.platform !== 'win32' && spawnSync('sh', ['-c', 'command -v lockf'], { stdio: 'ignore' }).status === 0;
}

/** Whether a run takes a slot, and if not, why: `ci`, `held` (a caller holds one) or `no-lockf`. */
export function leasePlan(env = process.env, { lockf = hasLockf } = {}) {
  if (env.CI) return { lease: false, reason: 'ci' };
  if (env.ATLAS_HEAVY_LOCK_HELD === '1') return { lease: false, reason: 'held' };
  if (!lockf()) return { lease: false, reason: 'no-lockf' };
  return { lease: true, reason: 'lease' };
}

const PACKAGE_RUNNERS = new Set(['pnpm', 'npm', 'yarn', 'npx']);
const PACKAGE_VERBS = new Set(['exec', 'run', 'dlx']);

function segmentName(segment) {
  const tokens = segment.trim().split(/\s+/).filter(Boolean);
  while (tokens.length > 0 && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[0])) tokens.shift();
  if (tokens.length === 0) return null;
  const program = path.basename(tokens[0]);
  const words = tokens.slice(1).filter((token) => !token.startsWith('-') && !token.startsWith('+'));
  if (PACKAGE_RUNNERS.has(program)) {
    const [first, second] = words;
    return path.basename((PACKAGE_VERBS.has(first) ? second : first) ?? program);
  }
  if (program === 'cargo' && words[0]) return `cargo ${words[0]}`;
  if (program === 'node' && words[0]) return `node ${path.basename(words[0])}`;
  return program;
}

/**
 * The name a holder file records: each chained command's script or program name, never its
 * arguments or paths (`pnpm build:unless-built && pnpm exec playwright test e2e/a.spec.ts` is
 * `build:unless-built + playwright`).
 */
export function commandName(command) {
  const names = String(command ?? '').split(/&&|\|\||;|\|/).map(segmentName).filter(Boolean);
  return [...new Set(names)].join(' + ') || 'command';
}

const lockFile = (directory, slot) => path.join(directory, `slot-${slot}.lock`);
const holderFile = (directory, slot) => path.join(directory, `slot-${slot}.json`);

/**
 * Starts a `lockf` process that holds one file's lock for as long as this process keeps its input
 * open. `ready` resolves true once the lock is held, false when it was busy (`wait: false`, or a
 * number of seconds to wait) or the process ended.
 */
export function holdLock(file, { wait }) {
  const limit = wait === true ? [] : ['-t', String(Number(wait))];
  const child = spawn('lockf', ['-k', '-s', ...limit, file, 'sh', '-c', HOLD], {
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const ready = new Promise((resolve) => {
    child.stdout.on('data', (chunk) => { if (String(chunk).includes('held')) resolve(true); });
    child.on('exit', () => resolve(false));
    child.on('error', () => resolve(false));
  });
  const release = () => {
    child.stdin.end();
    child.kill('SIGTERM');
  };
  return { child, ready, release };
}

function writeHolder(directory, slot, holder) {
  const file = holderFile(directory, slot);
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(holder)}\n`);
  renameSync(temporary, file);
}

function removeHolder(directory, slot, pid) {
  const file = holderFile(directory, slot);
  try {
    if (JSON.parse(readFileSync(file, 'utf8')).pid === pid) rmSync(file, { force: true });
  } catch { /* already gone or replaced */ }
}

const nothing = (waitedMs) => ({ slot: null, waitedMs, release() {} });

/** Takes the first of the slots `choose` names whose lock is free, each time it is asked. */
const firstFree = (directory, choose) => ({
  async attempt() {
    for (const slot of choose()) {
      const lock = holdLock(lockFile(directory, slot), { wait: false });
      if (await lock.ready) return { slot, lock };
    }
    return null;
  },
  giveUp() {},
});

/**
 * Waits for one slot in the system itself from the first time it is asked, so that a checkout from
 * before the line, which waits there, is not let in before it again and again.
 */
function waitsFor(directory, slot) {
  let lock = null;
  let isHeld = false;
  return {
    async attempt() {
      if (!lock) {
        lock = holdLock(lockFile(directory, slot), { wait: true });
        lock.ready.then((held) => { isHeld = held; });
      }
      await new Promise((resolve) => { setTimeout(resolve, 20); });
      return isHeld ? { slot, lock } : null;
    },
    giveUp: () => lock?.release(),
  };
}

/**
 * Waits in `line` until `way` gives a slot, and holds it. Choosing a slot and writing who has it happen
 * under one lock, so the next in line never chooses without knowing of this step.
 */
async function takeInLine({ directory, line, holder, waitMs, onWait, way }) {
  mkdirSync(directory, { recursive: true });
  const started = Date.now();
  const taken = await inLine({
    directory, line, waitMs,
    onWait: (wait) => onWait(listHolders({ directory }), wait),
    async attempt() {
      const choosing = holdLock(path.join(directory, `line-${line}.lock`), { wait: false });
      try {
        const won = await choosing.ready ? await way.attempt() : null;
        if (won) writeHolder(directory, won.slot, { ...holder, startedAt: new Date().toISOString() });
        return won;
      } finally { choosing.release(); }
    },
  });
  if (!taken) {
    way.giveUp();
    return nothing(Date.now() - started);
  }
  return {
    slot: taken.slot,
    waitedMs: Date.now() - started,
    release() {
      removeHolder(directory, taken.slot, holder.pid);
      taken.lock.release();
    },
  };
}

/** The one turn to compile Rust, which a checkout from before the places also takes for a whole step. */
const takeBuildSlot = (options) => takeInLine({ ...options, line: 'build', way: waitsFor(options.directory, BUILD_SLOT) });

/**
 * Takes a place for one heavy step, in the order the steps came: at once when no other is at work, else
 * when there is room. `alone` is a step that runs with no other, and with no Rust build. Resolves
 * `{ slot, waitedMs, release }`; `slot` is null when `waitMs` passed without one.
 */
export async function acquireSlot({
  directory = slotDirectory(), count = slotCount(), holder, waitMs = DEFAULT_WAIT_SECONDS * 1000,
  onWait = () => {}, alone = false, needs = needsOf(''), room = roomWatch(),
} = {}) {
  const places = Array.from({ length: count }, (_, at) => BUILD_SLOT + 1 + at);
  const place = await takeInLine({
    directory, line: 'steps', holder: { ...holder, alone, needs }, waitMs, onWait,
    way: firstFree(directory, () => {
      const atWork = new Map(listHolders({ directory })
        .filter(({ slot, state }) => slot !== BUILD_SLOT && state === 'held').map((row) => [row.slot, row.holder ?? {}]));
      const others = [...atWork.values()];
      if (others.length >= count) return [];
      if (others.length > 0 && (alone || others.some((one) => one.alone))) return [];
      if (others.length > 0 && !room(needs, others.map((one) => ({ needs: one.needs ?? needs, startedAt: Date.parse(one.startedAt) })))) return [];
      return places.filter((slot) => !atWork.has(slot));
    }),
  });
  if (!alone || place.slot === null) return place;
  const build = await takeBuildSlot({ directory, holder, waitMs: Math.max(0, waitMs - place.waitedMs), onWait });
  return {
    slot: place.slot,
    waitedMs: place.waitedMs + build.waitedMs,
    release() { build.release(); place.release(); },
  };
}

/**
 * The turn to compile, for a cargo call of a heavy step, and before it the build folder `target`: two
 * checkouts that share one would test each other's programs. The folder stays until `release`, the turn
 * until `built`.
 */
export async function compileTurn({ name, target, env = process.env, cwd = process.cwd(), out = process.stderr, lockf = hasLockf, folderTellsMs = FOLDER_TELLS_MS }) {
  if (env.CI || !lockf()) return { built() {}, release() {} };
  const directory = slotDirectory(env);
  mkdirSync(directory, { recursive: true });
  const waitMs = waitLimit(env);
  const started = Date.now();
  const folder = target ? holdLock(path.join(directory, `folder-${createHash('sha256').update(target).digest('hex').slice(0, 16)}.lock`), { wait: Math.ceil(waitMs / 1000) }) : null;
  const telling = setInterval(() => out.write(`[heavy-slots] ${name} waits for another checkout to leave ${path.basename(path.dirname(target))}/${path.basename(target)}.\n`), folderTellsMs);
  await folder?.ready;
  clearInterval(telling);
  const turn = await takeBuildSlot({
    directory, waitMs, holder: { pid: process.pid, worktree: worktreeName(cwd), command: name },
    onWait: (rows, { before }) => {
      const by = rows.find((row) => row.slot === BUILD_SLOT)?.holder;
      out.write(`[heavy-slots] ${name} waits for its turn to compile${by ? ` (${by.command} in ${by.worktree} compiles)` : ''}${before > 0 ? `, ${before} before it` : ''}.\n`);
    },
  });
  const waitedMs = Date.now() - started;
  if (waitedMs >= WAIT_WORTH_SAYING_MS) out.write(`[heavy-slots] waited ${(waitedMs / 1000).toFixed(1)}s to compile.\n`);
  return { built: () => turn.release(), release() { turn.release(); folder?.release(); } };
}

function lockHeld(file) {
  return spawnSync('lockf', ['-k', '-s', '-t', '0', file, 'true'], { stdio: 'ignore' }).status === LOCKF_BUSY;
}

/**
 * Every slot this folder has seen, in order: `held` with its holder (null while a run is between
 * taking the lock and writing its file), `stale` when the holder's process is gone or its lock is
 * free, and `free`.
 */
export function listHolders({ directory = slotDirectory(), alive = processAlive, held = lockHeld } = {}) {
  let names = [];
  try { names = readdirSync(directory); } catch { return []; }
  const slots = [...new Set(names.map((name) => /^slot-(\d+)\.(?:lock|json)$/.exec(name)?.[1]).filter(Boolean))]
    .map(Number).sort((a, b) => a - b);
  return slots.map((slot) => {
    let holder = null;
    try { holder = JSON.parse(readFileSync(holderFile(directory, slot), 'utf8')); } catch { holder = null; }
    const locked = held(lockFile(directory, slot));
    if (holder && (!locked || !alive(holder.pid))) return { slot, state: 'stale', holder };
    return { slot, state: locked ? 'held' : 'free', holder: locked ? holder : null };
  });
}

function since(startedAt, now) {
  const seconds = Math.max(0, Math.round((now - Date.parse(startedAt)) / 1000));
  return Number.isFinite(seconds) ? (seconds < 120 ? `${seconds}s` : `${Math.round(seconds / 60)} min`) : 'unknown';
}

const slotName = (slot) => (slot === BUILD_SLOT ? 'the Rust build' : `place ${slot}`);

function describeHolder(row, now) {
  if (!row.holder) return `${slotName(row.slot)}: held (holder not written yet)`;
  const { pid, worktree, command, startedAt } = row.holder;
  const gone = row.state === 'stale' ? (processAlive(pid) ? ', its lock is free' : ', process gone') : '';
  return `${slotName(row.slot)}: ${row.state === 'stale' ? 'stale' : 'held'} by ${command} in ${worktree} (pid ${pid}, ${since(startedAt, now)}${gone})`;
}

/** The lines `pnpm heavy:who` prints. */
export function whoLines(rows, { count, directory, now = Date.now() }) {
  const held = rows.filter((row) => row.state === 'held' && row.slot !== BUILD_SLOT).length;
  const lines = [`[heavy-slots] ${held} of ${count} places taken (${directory}).`];
  for (const row of rows) if (row.state !== 'free') lines.push(`  ${describeHolder(row, now)}`);
  return lines;
}

function waitLimit(env) {
  return (Number.parseInt(env.ATLAS_HEAVY_WAIT_SECONDS ?? '', 10) || DEFAULT_WAIT_SECONDS) * 1000;
}

function worktreeName(cwd) {
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8' });
  return path.basename(top.status === 0 && top.stdout.trim() ? top.stdout.trim() : cwd);
}

/** How long a stopped step's programs may take to end before they are ended without asking. */
const STOPPING_MS = 10_000;

/** Whether anything of the process group `leader` started still runs. */
function groupLives(leader) {
  try { process.kill(-leader, 0); return true; } catch (error) { return error.code === 'EPERM'; }
}

/** Resolves when nothing of the group is left, so that no program of a stopped step runs on without a slot. */
async function groupEnds(leader) {
  const until = Date.now() + STOPPING_MS;
  while (groupLives(leader)) {
    if (Date.now() > until) try { process.kill(-leader, 'SIGKILL'); } catch { /* it just ended */ }
    await new Promise((resolve) => { setTimeout(resolve, 50); });
  }
}

function runCommand(command, { cwd, env }) {
  return new Promise((resolve) => {
    // A group of its own: a signal to the shell alone would leave the compilers it started running.
    const grouped = process.platform !== 'win32';
    const child = spawn(command, { cwd, env, shell: true, stdio: 'inherit', detached: grouped });
    // Everything the step starts inherits this, so the person's own programs come before a build.
    if (child.pid && !env.CI && grouped && !measuresTime(command)) {
      try { setPriority(child.pid, YIELDING_PRIORITY); } catch { /* it already ended */ }
    }
    let stopped = false;
    const forward = (signal) => {
      stopped = true;
      if (!grouped) child.kill(signal);
      else try { process.kill(-child.pid, signal); } catch { /* it already ended */ }
    };
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, forward);
    child.on('error', () => resolve(1));
    child.on('exit', async (code, signal) => {
      if (stopped && grouped) await groupEnds(child.pid);
      for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.off(name, forward);
      resolve(code ?? 128 + (constants.signals[signal] ?? 0));
    });
  });
}

/** Awaits `run(env)` in a heavy slot (or at once, by `leasePlan`), with the environment it is to give what it starts. */
export async function inHeavySlot({ name, env = process.env, cwd = process.cwd(), out = process.stdout, lockf, alone = false, needs = needsOf(name), room }, run) {
  const plan = leasePlan(env, lockf ? { lockf } : {});
  if (!plan.lease) return run(env);
  const count = slotCount(env);
  const directory = slotDirectory(env);
  const holder = { pid: process.pid, worktree: worktreeName(cwd), command: name };
  const onWait = (rows, { before }) => {
    const held = rows.filter((row) => row.state === 'held' && row.holder).map((row) => `${row.holder.command} in ${row.holder.worktree}`);
    out.write(`[heavy-slots] ${name} waits for room${held.length ? ` beside ${held.join('; ')}` : ''}${before > 0 ? `, ${before} before it` : ''}. \`pnpm heavy:who\` lists them.\n`);
  };
  const lease = await acquireSlot({ directory, count, holder, waitMs: waitLimit(env), onWait, alone, needs, ...(room ? { room } : {}) });
  const waited = (lease.waitedMs / 1000).toFixed(1);
  if (lease.slot === null) {
    out.write(`[heavy-slots] waited ${waited}s without a place; running ${name} anyway.\n`);
  } else if (lease.waitedMs >= WAIT_WORTH_SAYING_MS) {
    out.write(`[heavy-slots] waited ${waited}s for a place; ${name} runs in place ${lease.slot} of ${count}.\n`);
  }
  const release = () => lease.release();
  process.on('exit', release);
  try {
    return await run({
      ...env, ...shareOfMachine(env), ATLAS_HEAVY_LOCK_HELD: '1',
      PATH: [CARGO_IN_TURN, env.PATH].filter(Boolean).join(path.delimiter), ...(alone ? { [IN_A_TURN]: '1' } : {}),
    });
  } finally {
    process.off('exit', release);
    release();
  }
}

/** Runs a shell command in a heavy slot (or at once, by `leasePlan`) and resolves its exit code. */
export function runHeavy({ command, name = commandName(command), cwd = process.cwd(), ...options } = {}) {
  return inHeavySlot({ alone: measuresTime(command), needs: needsOf(command), ...options, name, cwd }, (env) => runCommand(command, { cwd, env }));
}

/** `text` as one word of a shell command line. */
export const quote = (text) => `'${String(text).replace(/'/g, `'\\''`)}'`;

/** The argument list that runs `command` in a slot, for a caller that spawns without a shell. */
export function heavyArgs(command, name = commandName(command)) {
  return [SELF, 'run', '--name', name, '--', command];
}

/** The same as one shell command line, for a caller that spawns through a shell. */
export function heavyCommandLine(command, name = commandName(command)) {
  return [process.execPath, ...heavyArgs(command, name)].map(quote).join(' ');
}

async function main(argv) {
  const [verb, ...rest] = argv;
  if (verb === 'share') {
    for (const [name, value] of Object.entries(shareOfMachine())) process.stdout.write(`export ${name}=${value}\n`);
    return 0;
  }
  if (verb === 'who') {
    const directory = slotDirectory();
    for (const line of whoLines(listHolders({ directory }), { count: slotCount(), directory })) console.log(line);
    return 0;
  }
  const split = rest.indexOf('--');
  if (verb !== 'run' || split < 0 || split === rest.length - 1) {
    console.error('usage: heavy-slots.mjs run [--name <command name>] -- <shell command, or a program and its arguments>\n       heavy-slots.mjs who\n       heavy-slots.mjs share');
    return 2;
  }
  const nameAt = rest.indexOf('--name');
  const name = nameAt >= 0 && nameAt < split ? rest[nameAt + 1] : undefined;
  const words = rest.slice(split + 1);
  const command = words.length === 1 ? words[0] : words.map(quote).join(' ');
  return runHeavy({ command, name });
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2));
}
