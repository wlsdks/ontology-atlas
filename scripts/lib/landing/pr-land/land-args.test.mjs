import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { parseArgs } from './land-args.mjs';

describe('pr:land argument parsing', () => {
  it('reads a number with or without a hash, and what may go with it', () => {
    for (const argv of [['1572'], ['#1572'], ['--', '1572']]) assert.equal(parseArgs(argv).number, 1572);
    const plain = { ci: false, repairsMain: false, timeoutMinutes: 180, allowFailing: [], flaky: [] };
    assert.deepEqual(parseArgs(['12']), { number: 12, ...plain });
    assert.deepEqual(parseArgs(['12', '--repairs-main', '--flaky=A,B', '--allow-failing=C', '--timeout-minutes=5']),
      { number: 12, ci: false, repairsMain: true, timeoutMinutes: 5, allowFailing: ['C'], flaky: ['A', 'B'] });
    assert.deepEqual(parseArgs(['12', '--flaky=Test, part 1 of 3,B']).flaky, ['Test, part 1 of 3', 'B']);
    assert.deepEqual(parseArgs(['--ci', '12']), { number: 12, ...plain, ci: true });
  });

  it('refuses what it cannot act on, naming the usage', () => {
    for (const [argv, why] of [
      [[], /a pull request number is required; usage: pnpm pr:land/],
      [['--ci'], /a pull request number is required/],
      [['12', '13'], /one pull request per command/],
      [['12', '--no-wait'], /unknown argument: --no-wait; usage/],
      [['12', '--flaky='], /must name at least one/],
      [['12', '--timeout-minutes=0'], /must be positive/],
    ]) assert.throws(() => parseArgs(argv), why);
  });
});
