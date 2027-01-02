/**
 * One pool of compile jobs for every Rust build of this computer's heavy steps.
 *
 * Cargo and rustc start a further job only with a token from a pipe named in `CARGO_MAKEFLAGS`, as GNU
 * make does (its "jobserver"). Each build also has one job of its own, so none ever waits for another
 * to end, and all together start hardly more than one build alone would.
 *
 * A build that is killed takes the tokens it held with it. So the pool is made anew by a step that finds no
 * other at work, or finds the holder file that a killed or stopped one left. With an empty pool, or none, a
 * build goes on with its own job or with `CARGO_BUILD_JOBS`, and never waits.
 *
 * Each pool has a name of its own, and `build-jobs` is a link to the newest. A step keeps to the pool it
 * joined: a pipe that nobody holds open loses its tokens, so the newest may be empty once its step has left.
 */
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, constants, lstatSync, openSync, readdirSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync, writeSync } from 'node:fs';
import path from 'node:path';

const NEWEST = 'build-jobs';
const newestOf = (directory) => path.join(directory, NEWEST);

/** Whether a process has the pipe open. One that nobody holds has lost its tokens, and nobody can open it to write. */
function isHeldOpen(pipe) {
  try { closeSync(openSync(pipe, constants.O_WRONLY | constants.O_NONBLOCK)); return true; } catch { return false; }
}

/** The pipe the link names, or null where there is none with its tokens. */
function newestPipe(directory) {
  const link = newestOf(directory);
  if (lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink() !== true) return null;
  const pipe = path.join(directory, readlinkSync(link));
  return statSync(pipe, { throwIfNoEntry: false })?.isFIFO() === true && isHeldOpen(pipe) ? pipe : null;
}

/** Opened for both, so that the pipe keeps its tokens while this process lives and neither end waits. */
const open = (file) => openSync(file, constants.O_RDWR);

/** macOS and Linux number the question "how many bytes wait here" differently. */
const COUNT_WAITING = `my $n = pack("i", 0); ioctl(STDIN, ${process.platform === 'darwin' ? '0x4004667f' : '0x541b'}, $n) or exit 1; print unpack("i", $n)`;

/**
 * How many further jobs the newest pool has free, or null where none can be counted. Asked of a pipe opened
 * for reading alone: macOS answers 0 to one that is opened for both, however many wait.
 */
export function freeJobs(directory) {
  const pipe = newestPipe(directory);
  if (pipe === null) return null;
  const waiting = openSync(pipe, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const { status, stdout } = spawnSync('/usr/bin/perl', ['-e', COUNT_WAITING], { stdio: [waiting, 'pipe', 'ignore'], encoding: 'utf8' });
    return status === 0 ? Number(stdout) : null;
  } finally { closeSync(waiting); }
}

/** Makes a full pool the newest; what uses an older one goes on with that. */
function makePool(directory, jobs) {
  const pipe = `${newestOf(directory)}-${randomUUID()}`;
  if (spawnSync('mkfifo', ['-m', '600', pipe]).status !== 0) return null;
  const pool = open(pipe);
  // A build has one job of its own.
  writeSync(pool, '+'.repeat(Math.max(0, jobs - 1)));
  symlinkSync(path.basename(pipe), `${pipe}.link`);
  renameSync(`${pipe}.link`, newestOf(directory));
  return { pipe, pool };
}

function removePools(directory) {
  for (const name of readdirSync(directory)) {
    const pipe = path.join(directory, name);
    if (name.startsWith(`${NEWEST}-`) && !isHeldOpen(pipe)) rmSync(pipe, { force: true });
  }
}

/**
 * Joins the newest pool of `directory`, or makes one where `isNew` or where there is none. The first
 * step, with nobody beside it, clears those that no process holds. `env` tells cargo of the pool, and is empty where no
 * pipe can be made: cargo then counts its jobs by itself.
 */
export function joinPool({ directory, jobs, isNew, isFirst = false }) {
  if (isFirst) removePools(directory);
  const newest = isNew ? null : newestPipe(directory);
  const joined = newest === null ? makePool(directory, jobs) : { pipe: newest, pool: open(newest) };
  let pool = joined?.pool ?? null;
  const leave = () => {
    if (pool !== null) closeSync(pool);
    pool = null;
  };
  return {
    env: joined === null ? {} : { CARGO_MAKEFLAGS: `-j${jobs} --jobserver-auth=fifo:${joined.pipe}` },
    leave,
  };
}
