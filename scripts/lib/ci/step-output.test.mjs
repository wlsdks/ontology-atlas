import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { failureExcerpt, retriedTests } from './step-output.mjs';

const noise = (count) => Array.from({ length: count }, (_, index) => `noise ${index}`);
const CLOSING = ['', ' Test Files  1 failed (40)'];

describe('what a failed step says', () => {
  for (const [runner, opening] of [
    ['Vitest', '⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯'],
    ['node --test', '✖ failing tests:'],
    ['Playwright', '  1) [chromium] › tests/e2e/a.spec.ts:3:1 › opens'],
    ['cargo', 'error[E0308]: mismatched types'],
    ['cargo-nextest', '        FAIL [   0.012s] map-layout neural::tests::spreads'],
    ['tsc', "src/a.ts(3,1): error TS2322: Type 'string' is not assignable"],
  ]) {
    it(`starts where ${runner} names the failure and leaves what passed before out`, () => {
      const said = failureExcerpt([...noise(500), opening, 'the cause', ...CLOSING].join('\n'));
      assert.deepEqual(said.split('\n'), [opening, 'the cause', ...CLOSING]);
    });
  }

  it('cuts a long failure in its middle and says how much is left out', () => {
    const said = failureExcerpt(['✖ failing tests:', ...noise(400), 'the last line'].join('\n')).split('\n');
    assert.equal(said.length, 101);
    assert.equal(said[80], '  … 302 more lines');
    assert.equal(said.at(-1), 'the last line');
  });

  it('gives the last lines of an output no runner is known by', () => {
    assert.deepEqual(failureExcerpt(`${noise(500).join('\n')}\n`).split('\n'), noise(500).slice(-60));
  });

  it('reads through terminal colours', () => {
    assert.equal(failureExcerpt('passed\n\u001b[31m✖ failing tests:\u001b[0m\nit'), '✖ failing tests:\nit');
  });
});

describe('what a passed step says', () => {
  it('names only the tests that passed on a retry', () => {
    const nextest = ['PASS a', '   FLAKY 2/3 [   0.03s] map-layout neural::spreads', 'a flaky word in a title'].join('\n');
    assert.equal(retriedTests(nextest), '   FLAKY 2/3 [   0.03s] map-layout neural::spreads');
    assert.equal(retriedTests('  1 flaky\n  12 passed'), '  1 flaky');
    assert.equal(retriedTests(noise(50).join('\n')), '');
  });
});
