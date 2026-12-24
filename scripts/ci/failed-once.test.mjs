import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { test } from 'node:test';

import { runTwice, secondRun } from './failed-once.mjs';

const list = (files, otherErrors = 0) => JSON.stringify({ files: files.map((file) => ({ project: 'unit-node', file })), otherErrors });

test('only a few failed files, and nothing else wrong, earn a second run', () => {
  assert.deepEqual(secondRun(list(['b.test.ts', 'a.test.ts', 'a.test.ts'])), {
    files: ['a.test.ts', 'b.test.ts'], arguments: ['exec', 'vitest', 'run', 'a.test.ts', 'b.test.ts', '--project=unit-node'],
  });
  for (const other of [null, list([]), list(['a.test.ts'], 1), list(['a', 'b', 'c', 'd', 'e', 'f'])]) assert.equal(secondRun(other), null);
});

/** The answers of the sweep and of the second run, and what the sweep wrote about its failures. */
function tried(statuses, written) {
  const calls = [];
  const lines = [];
  const run = (program, rest, { env }) => {
    calls.push([program, ...rest].join(' '));
    if (written && env.VITEST_FAILED_FILE) writeFileSync(env.VITEST_FAILED_FILE, written);
    return { status: statuses.shift() };
  };
  return { status: runTwice(['pnpm', 'exec', 'vitest', 'run'], { run, log: (line) => lines.push(line), env: {} }), calls, lines };
}

test('a file that passes in a new process is named and turns the sweep green; one that fails twice does not', () => {
  const passed = tried([1, 0], list(['a.test.ts']));
  assert.equal(passed.status, 0);
  assert.deepEqual(passed.calls, ['pnpm exec vitest run', 'pnpm exec vitest run a.test.ts --project=unit-node']);
  assert.equal(passed.lines.at(-1), '::warning title=A test failed, then passed::a.test.ts');
  const failed = tried([1, 1], list(['a.test.ts']));
  assert.equal(failed.status, 1);
  assert.ok(!failed.lines.some((line) => line.startsWith('::warning')));
});

test('a green sweep runs once, and so does one that failed without a list', () => {
  assert.deepEqual([tried([0], list([])).calls.length, tried([1]).calls.length], [1, 1]);
  assert.equal(tried([null]).status, 1);
});
