#!/usr/bin/env node
/**
 * Runs one focused-check step and ends it when it stops printing, so a hung step costs minutes and
 * has a name instead of holding the run forever. The runner waits in `spawnSync` and cannot watch
 * anything itself, so this process stands between them:
 *
 *   node scripts/lib/ci/watched-step.mjs --silent-limit-ms=<ms> -- <shell command>
 *
 * The step gets a process group of its own and no input. Its exit code is passed on, and is
 * `SILENT_EXIT` when it was ended for silence.
 */
import { spawn, spawnSync } from 'node:child_process';
import { constants } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);

/** What `timeout` exits with; no check here uses it. */
export const SILENT_EXIT = 124;

const MINUTE_MS = 60_000;
const DEFAULT_SILENT_LIMIT_MS = 5 * MINUTE_MS;

const SILENT_LONGER = [
  {
    // The shipped profile links every crate as one unit (`lto = "fat"`, `codegen-units = 1`), and
    // cargo prints nothing from the last crate's "Compiling" line until that link is done.
    command: /\bcargo build --release\b|\bpnpm mcp:build-binary\b|\bbuild-site-data\.mjs\b/,
    limitMs: 15 * MINUTE_MS,
  },
];

/** How long `command` may print nothing. A chain gets the longest limit among its parts. */
export function silentLimitMs(command) {
  const longer = SILENT_LONGER.filter((step) => step.command.test(command)).map((step) => step.limitMs);
  return Math.max(DEFAULT_SILENT_LIMIT_MS, ...longer);
}

export function describeSilence(ms) {
  return ms < MINUTE_MS ? `${ms / 1000} s` : `${Math.round(ms / MINUTE_MS)} min`;
}

const TICKS_PER_LIMIT = 30;

/**
 * Counts silence in ticks, not by the clock: a Mac that slept, or a process that got no processor
 * time, adds one tick and not the hours in between.
 */
export function createSilenceCounter() {
  let silentTicks = 0;
  return {
    heard() { silentTicks = 0; },
    /** Whether this tick is the one that reaches the limit. */
    tick() { return ++silentTicks === TICKS_PER_LIMIT; },
  };
}

/**
 * The process groups of `root` and everything it started. Playwright starts its browsers and its
 * server in groups of their own, which a signal to the step's group does not reach. O(processes).
 */
function processGroupsUnder(root) {
  const listed = spawnSync('ps', ['-axo', 'pid=,ppid=,pgid='], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const childrenOf = new Map();
  for (const line of (listed.stdout ?? '').split('\n')) {
    const [pid, parent, group] = line.trim().split(/\s+/).map(Number);
    if (!group) continue;
    if (!childrenOf.has(parent)) childrenOf.set(parent, []);
    childrenOf.get(parent).push({ pid, group });
  }
  const groups = new Set([root]);
  const visit = [root];
  while (visit.length > 0) {
    for (const child of childrenOf.get(visit.pop()) ?? []) {
      groups.add(child.group);
      visit.push(child.pid);
    }
  }
  return [...groups];
}

/** Whether the group still had a process to signal; signal 0 only asks. */
function signalGroup(group, signal) {
  try {
    process.kill(-group, signal);
    return true;
  } catch {
    return false;
  }
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const KILL_GRACE_MS = 10_000;
const GONE_POLL_MS = 50;

/** Whether every group is gone within `ms`. */
async function groupsEnd(groups, ms) {
  for (let waitedMs = 0; waitedMs < ms; waitedMs += GONE_POLL_MS) {
    if (!groups.some((group) => signalGroup(group, 0))) return true;
    await pause(GONE_POLL_MS);
  }
  return false;
}

/** Interrupts the step as Ctrl-C does, so its tools clean up, then kills what is left. */
async function endStep(pid, graceMs) {
  const groups = processGroupsUnder(pid);
  signalGroup(pid, 'SIGINT');
  if (await groupsEnd(groups, graceMs)) return;
  for (const group of groups) signalGroup(group, 'SIGKILL');
  await groupsEnd(groups, KILL_GRACE_MS);
}

/** A process the step left running may hold its output open; what the step itself wrote is here by then. */
const LAST_OUTPUT_MS = 1000;

/** Resolves the step's exit code, or `SILENT_EXIT` once it and everything it started were ended. */
export async function runWatched(command, { limitMs, graceMs = KILL_GRACE_MS, out = process.stdout, error = process.stderr }) {
  const child = spawn(command, { shell: true, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const silence = createSilenceCounter();
  let ending = null;
  let endedCode = null;
  const end = (code) => {
    if (ending) return;
    endedCode = code;
    ending = endStep(child.pid, graceMs);
  };
  const closed = new Promise((resolve) => child.on('close', resolve));
  for (const [from, to] of [[child.stdout, out], [child.stderr, error]]) {
    from.on('data', () => silence.heard());
    from.pipe(to, { end: false });
  }
  const ticking = setInterval(() => { if (silence.tick()) end(SILENT_EXIT); }, limitMs / TICKS_PER_LIMIT);
  const stopSignals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  const stop = (signal) => end(128 + constants.signals[signal]);
  for (const signal of stopSignals) process.on(signal, stop);

  const code = await new Promise((resolve) => {
    child.on('error', () => resolve(1));
    child.on('exit', (status, signal) => resolve(status ?? 128 + constants.signals[signal]));
  });
  clearInterval(ticking);
  await ending;
  // Unreferenced, so a step whose output closed at once does not wait for the timer.
  await Promise.race([closed, new Promise((resolve) => { setTimeout(resolve, LAST_OUTPUT_MS).unref(); })]);
  child.stdout.destroy();
  child.stderr.destroy();
  for (const signal of stopSignals) process.off(signal, stop);
  if (endedCode === SILENT_EXIT) {
    error.write(`[focused-checks] ended after ${describeSilence(limitMs)} without output, with every process it started: ${command}\n`);
  }
  return endedCode ?? code;
}

const quote = (text) => `'${String(text).replace(/'/g, `'\\''`)}'`;

/** The shell command line that runs `command` watched. */
export function watchedCommandLine(command, limitMs = silentLimitMs(command)) {
  return [process.execPath, SELF, `--silent-limit-ms=${limitMs}`, '--', command].map(quote).join(' ');
}

if (process.argv[1] && path.resolve(process.argv[1]) === SELF) {
  const [limit, separator, command] = process.argv.slice(2);
  const limitMs = Number(/^--silent-limit-ms=(\d+)$/.exec(limit ?? '')?.[1]);
  if (!limitMs || separator !== '--' || !command) {
    console.error('usage: watched-step.mjs --silent-limit-ms=<ms> -- <shell command>');
    process.exitCode = 2;
  } else {
    process.exitCode = await runWatched(command, { limitMs });
  }
}
