#!/usr/bin/env node
/**
 * Runs one focused-check step and ends it when it stops printing, so a hung step costs minutes and
 * has a name instead of holding the run forever. The runner waits in `spawnSync` and cannot watch
 * anything itself, so this process stands between them:
 *
 *   node scripts/lib/ci/watched-step.mjs --silent-limit-ms=<ms> [--log=<file>] -- <shell command>
 *
 * With `--log` the step's output goes to that file and only its cause is printed when it fails
 * (`step-output.mjs`); the file of a step that passed is removed.
 *
 * The step gets a process group of its own and no input. A program of that group that still runs after
 * the step is ended, and fails a step that passed. Its exit code is passed on, and is
 * `SILENT_EXIT` when it was ended for silence.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { constants, tmpdir } from 'node:os';
import path from 'node:path';
import { finished } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

import { describeLeft, endLeftPrograms, programsOfGroup } from './left-programs.mjs';
import { failureExcerpt, retriedTests } from './step-output.mjs';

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

/** Everything `root` started that still runs; `last` marks a process that itself waits for no other. O(processes). */
function processesUnder(root) {
  const listed = spawnSync('ps', ['-axo', 'pid=,ppid=,pgid=,time=,command='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  const childrenOf = new Map();
  for (const line of (listed.stdout ?? '').split('\n')) {
    const [, pid, parent, group, processorTime, command] = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line) ?? [];
    if (!pid) continue;
    if (!childrenOf.has(Number(parent))) childrenOf.set(Number(parent), []);
    childrenOf.get(Number(parent)).push({ pid: Number(pid), group: Number(group), processorTime, command });
  }
  const found = [];
  const visit = [root];
  while (visit.length > 0) {
    for (const child of childrenOf.get(visit.pop()) ?? []) {
      found.push({ ...child, last: !childrenOf.has(child.pid) });
      visit.push(child.pid);
    }
  }
  return found;
}

const NAMED_PROCESSES = 6;

/** The processes a silent step was waiting for, so the log says what hung and whether it was working. */
function describeWaiting(processes) {
  const last = processes.filter((process) => process.last);
  const lines = last.slice(0, NAMED_PROCESSES).map(({ pid, processorTime, command }) => `  ${pid} (processor ${processorTime}): ${command.slice(0, 200)}`);
  if (last.length > NAMED_PROCESSES) lines.push(`  and ${last.length - NAMED_PROCESSES} more`);
  return lines.length === 0 ? '' : `[focused-checks] it was waiting for:\n${lines.join('\n')}\n`;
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

/**
 * Interrupts the step as Ctrl-C does, so its tools clean up, then kills what is left. Playwright
 * starts its browsers and its server in groups of their own, which a signal to the step's group does
 * not reach, so every group under the step is ended.
 */
async function endStep(pid, processes, graceMs) {
  const groups = [...new Set([pid, ...processes.map(({ group }) => group)])];
  signalGroup(pid, 'SIGINT');
  if (await groupsEnd(groups, graceMs)) return;
  for (const group of groups) signalGroup(group, 'SIGKILL');
  await groupsEnd(groups, KILL_GRACE_MS);
}

/** A process the step left running may hold its output open; what the step itself wrote is here by then. */
const LAST_OUTPUT_MS = 1000;

/** Resolves the step's exit code, or `SILENT_EXIT` once it and everything it started were ended. */
export async function runWatched(command, { limitMs, graceMs = KILL_GRACE_MS, timeToEndMs, out = process.stdout, error = process.stderr }) {
  const child = spawn(command, { shell: true, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const silence = createSilenceCounter();
  let ending = null;
  let endedCode = null;
  let waitingFor = '';
  const end = (code) => {
    if (ending) return;
    endedCode = code;
    const processes = processesUnder(child.pid);
    waitingFor = describeWaiting(processes);
    ending = endStep(child.pid, processes, graceMs);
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
  const left = ending || !signalGroup(child.pid, 0) ? [] : await endLeftPrograms(() => programsOfGroup(child.pid), { timeToEndMs });
  if (left.length > 0) error.write(describeLeft(left));
  // Unreferenced, so a step whose output closed at once does not wait for the timer.
  await Promise.race([closed, new Promise((resolve) => { setTimeout(resolve, LAST_OUTPUT_MS).unref(); })]);
  child.stdout.destroy();
  child.stderr.destroy();
  for (const signal of stopSignals) process.off(signal, stop);
  if (endedCode === SILENT_EXIT) {
    error.write(`[focused-checks] ended after ${describeSilence(limitMs)} without output, with every process it started: ${command}\n${waitingFor}`);
  }
  return endedCode ?? (code || (left.length > 0 ? 1 : 0));
}

const quote = (text) => `'${String(text).replace(/'/g, `'\\''`)}'`;

/** The shell command line that runs `command` watched, its output kept in `log` when one is given. */
export function watchedCommandLine(command, limitMs = silentLimitMs(command), log = null) {
  return [process.execPath, SELF, `--silent-limit-ms=${limitMs}`, ...(log ? [`--log=${log}`] : []), '--', command].map(quote).join(' ');
}

const LOG_FOLDER = path.join(tmpdir(), 'atlas-check-logs');
const LOG_KEPT_MS = 3 * 24 * 60 * MINUTE_MS;
let logsNamed = 0;

/** A file for one step's output; logs of failed steps older than three days go. */
export function newStepLog({ folder = LOG_FOLDER, now = Date.now() } = {}) {
  mkdirSync(folder, { recursive: true });
  if (logsNamed === 0) {
    for (const name of readdirSync(folder)) {
      const file = path.join(folder, name);
      if (now - (statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? now) > LOG_KEPT_MS) rmSync(file, { force: true });
    }
  }
  logsNamed += 1;
  return path.join(folder, `${now}-${process.pid}-${logsNamed}.log`);
}

/** Runs the step with its output in `log`, then prints its cause, or the tests it had to retry. */
export async function runLogged(command, { log, out = process.stdout, ...options }) {
  const file = createWriteStream(log);
  const code = await runWatched(command, { ...options, out: file, error: file });
  file.end();
  await finished(file);
  const text = readFileSync(log, 'utf8');
  const said = code === 0 ? retriedTests(text) : failureExcerpt(text);
  if (said) out.write(`${said}\n`);
  if (code === 0) rmSync(log, { force: true });
  else out.write(`[focused-checks] whole output (${Math.ceil(text.length / 1024)} KB): ${log}\n`);
  return code;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const separator = args.indexOf('--');
  const option = (name) => args.slice(0, separator).find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
  const limitMs = Number(option('silent-limit-ms'));
  const command = args[separator + 1];
  const log = option('log');
  if (!limitMs || separator < 0 || !command) {
    console.error('usage: watched-step.mjs --silent-limit-ms=<ms> [--log=<file>] -- <shell command>');
    process.exitCode = 2;
  } else {
    process.exitCode = log ? await runLogged(command, { limitMs, log }) : await runWatched(command, { limitMs });
  }
}
