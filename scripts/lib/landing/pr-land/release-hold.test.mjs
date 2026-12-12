import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { called, component, fakeWorld, runConductor } from './fake-github.mjs';
import { green } from './recorded-rollup.mjs';
import { releaseHold } from './release-hold.mjs';
import { runPrLand } from '../../../landing/pr-land.mjs';

const MINUTE = 60_000;
const START = Date.parse('2026-09-26T10:00:00Z');
const run = (extra = {}) => ({ id: 7, title: 'Release Desktop v2.0.0', status: 'in_progress', createdMs: START, ...extra });
/** A release run that ends `minutes` after the world starts. */
const endsAfter = (minutes) => (now) => [run({ status: now < START + minutes * MINUTE ? 'in_progress' : 'completed' })];
const ready = (number) => component(number, { isDraft: false, statusCheckRollup: green() });
const minutesOf = (world) => (world.deps.now() - START) / MINUTE;

describe('when main stays still for a release', () => {
  const bump = { version: '2.0.0', atMs: START };
  const CASES = [
    ['a running release holds it', { runs: [run()], bump: null, at: 40 }, /Release Desktop v2\.0\.0 is running.*gh run cancel 7/],
    ['a release waiting for its approval holds it', { runs: [run({ status: 'waiting' })], bump: null, at: 40 }, /is running/],
    ['a release behind a newer finished one still holds it', { runs: [run({ id: 8, status: 'completed' }), run()], bump: null, at: 1 }, /gh run cancel 7/],
    ['an ended release does not', { runs: [run({ status: 'completed' })], bump, at: 5 }, null],
    ['a run left unfinished for over two hours does not', { runs: [run({ status: 'waiting' })], bump: null, at: 121 }, null],
    ['a version just merged holds it until its run starts', { runs: [run({ status: 'completed', createdMs: START - MINUTE })], bump, at: 9 }, /version 2\.0\.0/],
    ['a version nobody released within 15 minutes does not', { runs: [], bump, at: 15 }, null],
    ['no release and no new version do not', { runs: [], bump: null, at: 0 }, null],
  ];
  for (const [name, { runs, bump: set, at }, expected] of CASES) {
    it(name, () => {
      const hold = releaseHold({ runs, bump: set, now: START + at * MINUTE });
      if (expected === null) assert.equal(hold, null);
      else assert.match(hold, expected);
    });
  }
});

describe('landing while a release runs', () => {
  it('merges a green pull request directly only once the release ended', () => {
    const world = fakeWorld({ prs: [ready(11)], releaseRuns: endsAfter(30) });
    assert.equal(runPrLand(['11'], world.io, () => world.deps), 0);
    assert.equal(called(world, 'mergePr').length, 1);
    assert.ok(minutesOf(world) >= 30, `merged after ${minutesOf(world)} minutes`);
    assert.equal(world.out.filter((line) => line.includes('is running, so main stays still')).length, 1);
    assert.equal(called(world, 'addLabel').length, 0);
  });

  it('keeps a green train open and lands that same train after the release', () => {
    const world = fakeWorld({ prs: [component(11), component(12)], queued: [11, 12], releaseRuns: endsAfter(60) });
    const result = runConductor(world);
    assert.deepEqual([result.state, result.landed], ['drained', [11, 12]]);
    assert.ok(minutesOf(world) >= 60, `merged after ${minutesOf(world)} minutes`);
    assert.equal(world.trains.size, 1);
  });

  it('queues with --no-wait instead of merging directly', () => {
    const world = fakeWorld({ prs: [ready(11)], releaseRuns: endsAfter(30) });
    assert.equal(runPrLand(['11', '--no-wait'], world.io, () => world.deps), 0);
    assert.equal(called(world, 'mergePr').length, 0);
    assert.equal(called(world, 'addLabel').length, 1);
  });

  it('gives up at its own deadline, merging nothing', () => {
    const world = fakeWorld({ prs: [ready(11)], releaseRuns: endsAfter(60) });
    assert.equal(runPrLand(['11', '--timeout-minutes=10'], world.io, () => world.deps), 1);
    assert.equal(called(world, 'mergePr').length, 0);
    assert.ok(minutesOf(world) < 60);
  });

  it('lands with a warning when the release runs cannot be read', () => {
    const world = fakeWorld({ prs: [ready(11)], releaseRuns: () => null });
    assert.equal(runPrLand(['11'], world.io, () => world.deps), 0);
    assert.ok(world.out.some((line) => line.includes('release runs could not be read')));
  });
});

describe('whoever lands the version is free to release it', () => {
  it('leaves the queue to the next lander after a direct merge', () => {
    const world = fakeWorld({ prs: [ready(11), component(12)], queued: [12], bump: () => (world.pulls.get(11).state === 'MERGED' ? START : null) });
    assert.equal(runPrLand(['11'], world.io, () => world.deps), 0);
    assert.equal(world.trains.size, 0);
    assert.equal(world.pulls.get(12).state, 'OPEN');
    assert.ok(minutesOf(world) < 1);
  });

  it('stops conducting after the train that carried it, and the rest stays queued', () => {
    let mergedAt = null;
    const bump = (now) => (called(world, 'mergePr').length > 0 ? (mergedAt ??= now) : null);
    const world = fakeWorld({ prs: [component(11), component(12)], queued: [11, 12], bump });
    const result = runConductor(world, { batch: 1 });
    assert.deepEqual([result.state, result.landed], ['held', [11]]);
    assert.equal(world.pulls.get(12).state, 'OPEN');
    assert.ok(world.pulls.get(12).labels.length > 0);
    assert.equal(world.locks.size, 0);
  });
});
