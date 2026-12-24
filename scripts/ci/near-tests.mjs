/**
 * The unit tests a pull request runs of those its change reaches. Main's next run, at most an hour later,
 * compares with the last commit it passed on and starts every one of them.
 */
import { readTestReach } from '../lib/import-graph/test-reach.mjs';
import { readDurations } from './vitest-weights.mjs';

/**
 * Of 21 real unit-test faults in 449 failed runs up to 24 December 2026, a test within two imports of the
 * change or a quick one showed all 21; within two alone missed one, within one three.
 */
const NEAR_STEPS = 2;
const QUICK_SECONDS = 0.5;

/** The measured seconds of each test file, whatever project ran it. */
function secondsByFile(durations) {
  return new Map(Object.entries(durations).map(([key, seconds]) => [key.slice(key.indexOf(':') + 1), seconds]));
}

/**
 * The tests reached from `changed` and from `sources`, which stand for what no import shows, parted
 * into `near` and `far`. Near are those within two imports, the quick ones, those with no measured time
 * yet, and the nearest of a changed file that has none within two.
 */
export function nearTests(changed, sources, { reach = readTestReach(), durations = readDurations() } = {}) {
  const seconds = secondsByFile(durations);
  const nearest = new Set(reach.nearestTests(changed));
  const near = [];
  const far = [];
  for (const [test, steps] of reach.testSteps(changed, sources)) {
    const isNear = steps <= NEAR_STEPS || (seconds.get(test) ?? 0) < QUICK_SECONDS || nearest.has(test);
    (isNear ? near : far).push(test);
  }
  return { near: near.sort(), far: far.sort() };
}
