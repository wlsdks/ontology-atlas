import assert from 'node:assert/strict';
import { closeSync, constants, mkdtempSync, openSync, readdirSync, readSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { freeJobs, joinPool } from './build-jobs.mjs';

describe('the pool of compile jobs', { skip: process.platform === 'win32' && 'no named pipes' }, () => {
  const inScratch = (run) => () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'build-jobs-'));
    try { run(directory); } finally { rmSync(directory, { recursive: true, force: true }); }
  };
  /** Takes every token there is, as builds do. */
  const takesAll = ({ env }) => {
    const pipe = openSync(env.CARGO_MAKEFLAGS.split('fifo:')[1], constants.O_RDWR | constants.O_NONBLOCK);
    try { return readSync(pipe, Buffer.alloc(99)); } catch (error) {
      if (error.code === 'EAGAIN') return 0;
      throw error;
    } finally { closeSync(pipe); }
  };

  it('is one for all who join, with a job less than asked for, since each build has its own', inScratch((directory) => {
    const first = joinPool({ directory, jobs: 6, isNew: true });
    const second = joinPool({ directory, jobs: 6, isNew: false });
    assert.match(first.env.CARGO_MAKEFLAGS, /^-j6 --jobserver-auth=fifo:\//);
    assert.equal(second.env.CARGO_MAKEFLAGS, first.env.CARGO_MAKEFLAGS);
    assert.deepEqual([takesAll(second), takesAll(first)], [5, 0]);
    first.leave();
    second.leave();
  }));

  it('is full again for a step that is to make it anew', inScratch((directory) => {
    const killed = joinPool({ directory, jobs: 6, isNew: true });
    takesAll(killed);
    const next = joinPool({ directory, jobs: 6, isNew: true });
    assert.equal(takesAll(next), 5);
    killed.leave();
    next.leave();
  }));

  it('stays full for a step at work when another made one anew and left', inScratch((directory) => {
    const long = joinPool({ directory, jobs: 6, isNew: true });
    const next = joinPool({ directory, jobs: 6, isNew: true });
    next.leave();
    assert.equal(takesAll(long), 5);
    long.leave();
  }));

  it('is not joined once nobody holds it open', inScratch((directory) => {
    const long = joinPool({ directory, jobs: 6, isNew: true });
    joinPool({ directory, jobs: 6, isNew: true }).leave();
    const late = joinPool({ directory, jobs: 6, isNew: false });
    assert.deepEqual([takesAll(late), takesAll(long)], [5, 5]);
    late.leave();
    long.leave();
  }));

  it('stays for a build that outlived its step', inScratch((directory) => {
    const outlived = joinPool({ directory, jobs: 6, isNew: true });
    joinPool({ directory, jobs: 6, isNew: true, isFirst: true }).leave();
    assert.equal(takesAll(outlived), 5);
    outlived.leave();
  }));

  it('goes once a step finds nobody beside it', inScratch((directory) => {
    for (const isNew of [true, true, true]) joinPool({ directory, jobs: 6, isNew }).leave();
    assert.equal(readdirSync(directory).length, 4);
    const first = joinPool({ directory, jobs: 6, isNew: true, isFirst: true });
    assert.equal(readdirSync(directory).length, 2);
    assert.equal(takesAll(first), 5);
    first.leave();
  }));

  it('tells how many jobs are free and takes none of them', inScratch((directory) => {
    assert.equal(freeJobs(directory), null);
    const step = joinPool({ directory, jobs: 6, isNew: true });
    assert.deepEqual([freeJobs(directory), freeJobs(directory)], [5, 5]);
    takesAll(step);
    assert.equal(freeJobs(directory), 0);
    step.leave();
  }));

  it('is made where there is none yet', inScratch((directory) => {
    const late = joinPool({ directory, jobs: 2, isNew: false });
    assert.equal(takesAll(late), 1);
    late.leave();
  }));
});
