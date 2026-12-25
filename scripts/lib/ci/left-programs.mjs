/**
 * The programs a run started and left behind. Each caller asks only about what is its own, a folder it
 * made for this run or the process group it started, so a program of another session is never counted
 * or ended.
 */
import { spawnSync } from 'node:child_process';

const POLL_MS = 50;
/** A program that was told to end, or that looks once a second whether its test still runs. */
const TIME_TO_END_MS = 5000;
const KILL_TAKES_MS = 1000;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function runs(pid) {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

function printed(program, args) {
  const run = spawnSync(program, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  return (run.stdout ?? '').split('\n');
}

function listed() {
  return printed('ps', ['-axo', 'pid=,ppid=,pgid=,command=']).flatMap((line) => {
    const [, pid, parent, group, command] = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(line) ?? [];
    return pid ? [{ pid: Number(pid), parent: Number(parent), group: Number(group), command }] : [];
  });
}

/** Whose working folder is `folder` or under it. None where `lsof` is missing. */
function workingIn(folder) {
  const found = new Set();
  let pid = 0;
  for (const line of printed('lsof', ['-a', '-u', String(process.getuid()), '-d', 'cwd', '-Fpn'])) {
    if (line.startsWith('p')) pid = Number(line.slice(1));
    else if (line === `n${folder}` || line.startsWith(`n${folder}/`)) found.add(pid);
  }
  return found;
}

/** Takes in a program whose parent ended. */
const INIT = 1;

/**
 * Those started from a file of `folder`, given one of its files, or at work in it, once the run is over.
 * Whatever the run left has lost its parent, or its parent is left too. A person's shell that looks into
 * the folder, and what it started there, has a parent elsewhere and is not among them. `folder` is a real path.
 */
export function programsOfFolder(folder) {
  const working = workingIn(folder);
  const there = listed().filter(({ pid, command }) => working.has(pid) || command.includes(`${folder}/`));
  const left = new Map();
  for (let found = [{ pid: INIT }]; found.length > 0;) {
    const parents = new Set(found.map(({ pid }) => pid));
    found = there.filter(({ pid, parent }) => parents.has(parent) && !left.has(pid));
    for (const program of found) left.set(program.pid, program);
  }
  return [...left.values()];
}

export function programsOfGroup(group) {
  return listed().filter((program) => program.group === group);
}

/** Gives what `look` finds a moment to end, ends the rest, and returns those it had to end. */
export async function endLeftPrograms(look, { timeToEndMs = TIME_TO_END_MS } = {}) {
  let left = look();
  for (let waitedMs = 0; left.length > 0 && waitedMs < timeToEndMs; waitedMs += POLL_MS) {
    await pause(POLL_MS);
    left = look();
  }
  for (const { pid } of left) {
    try { process.kill(pid, 'SIGKILL'); } catch { /* it ended just now */ }
  }
  for (let waitedMs = 0; left.some(({ pid }) => runs(pid)) && waitedMs < KILL_TAKES_MS; waitedMs += POLL_MS) await pause(POLL_MS);
  return left;
}

export function describeLeft(left) {
  const lines = left.map(({ pid, command }) => `  ${pid}: ${command.slice(0, 200)}`);
  return `error: ${left.length} program${left.length === 1 ? '' : 's'} still ran after the run that started them, and ${left.length === 1 ? 'was' : 'were'} ended. End each with its test:\n${lines.join('\n')}\n`;
}
