/**
 * One pool of compile jobs for every Rust build of this computer's heavy steps.
 *
 * Cargo and rustc start a further job only with a token from a pipe named in `CARGO_MAKEFLAGS`, as GNU
 * make does (its "jobserver"). Each build also has one job of its own, so none ever waits for another
 * to end, and all together start hardly more than one build alone would.
 *
 * A build that is killed takes the tokens it held with it. So the pool is made anew by a step that finds no
 * other at work or finds what a killed one left, and after a step that was stopped. With an empty pool, or
 * none, a build goes on with its own job or with `CARGO_BUILD_JOBS`, and never waits.
 */
import { spawnSync } from 'node:child_process';
import { closeSync, constants, openSync, renameSync, rmSync, statSync, writeSync } from 'node:fs';
import path from 'node:path';

const pipeOf = (directory) => path.join(directory, 'build-jobs');

const isPipe = (file) => statSync(file, { throwIfNoEntry: false })?.isFIFO() === true;

/** Opened for both, so that the pipe keeps its tokens while this process lives and neither end waits. */
const open = (file) => openSync(file, constants.O_RDWR);

/** Puts a full pool in the place of the one that is there; what uses that one goes on with it. */
function makePool(directory, jobs) {
  const made = `${pipeOf(directory)}.${process.pid}`;
  rmSync(made, { force: true });
  if (spawnSync('mkfifo', ['-m', '600', made]).status !== 0) return null;
  const pool = open(made);
  // A build has one job of its own.
  writeSync(pool, '+'.repeat(Math.max(0, jobs - 1)));
  renameSync(made, pipeOf(directory));
  return pool;
}

/**
 * Joins the pool of `directory`, or makes it where `isNew` or where there is none. `env` tells cargo of
 * it, and is empty where no pipe can be made: cargo then counts its jobs by itself.
 */
export function joinPool({ directory, jobs, isNew }) {
  let pool = !isNew && isPipe(pipeOf(directory)) ? open(pipeOf(directory)) : makePool(directory, jobs);
  const leave = () => {
    if (pool !== null) closeSync(pool);
    pool = null;
  };
  return {
    env: pool === null ? {} : { CARGO_MAKEFLAGS: `-j${jobs} --jobserver-auth=fifo:${pipeOf(directory)}` },
    leave,
    /** For a step that was stopped with tokens in its hands. */
    renew() {
      leave();
      pool = makePool(directory, jobs);
    },
  };
}
