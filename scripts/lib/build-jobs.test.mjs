import assert from 'node:assert/strict';
import { closeSync, constants, mkdtempSync, openSync, readSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { joinPool } from './build-jobs.mjs';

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
    const first = joinPool({ directory, jobs: 6, isFirst: true });
    const second = joinPool({ directory, jobs: 6, isFirst: false });
    assert.match(first.env.CARGO_MAKEFLAGS, /^-j6 --jobserver-auth=fifo:\//);
    assert.equal(second.env.CARGO_MAKEFLAGS, first.env.CARGO_MAKEFLAGS);
    assert.deepEqual([takesAll(second), takesAll(first)], [5, 0]);
    first.leave();
    second.leave();
  }));

  it('is full again for a step that finds no other at work, and after one that was stopped', inScratch((directory) => {
    const killed = joinPool({ directory, jobs: 6, isFirst: true });
    takesAll(killed);
    killed.renew();
    assert.equal(takesAll(killed), 5);
    const next = joinPool({ directory, jobs: 6, isFirst: true });
    assert.equal(takesAll(next), 5);
    killed.leave();
    next.leave();
  }));

  it('is made where there is none yet', inScratch((directory) => {
    const late = joinPool({ directory, jobs: 2, isFirst: false });
    assert.equal(takesAll(late), 1);
    late.leave();
  }));
});
