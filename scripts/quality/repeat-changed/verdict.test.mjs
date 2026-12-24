import assert from 'node:assert/strict';
import { test } from 'node:test';

import { judgePasses } from './verdict.mjs';

const ran = (file, state = 'passed') => [{ file, line: 3, title: 'adds', state, errors: state === 'failed' ? [{ message: 'expected 1\nmore' }] : [] }, { file, end: true, errors: [] }];
const pass = (seed, rows, more = {}) => ({ seed, status: 0, timedOut: false, output: '', rows, ...more });

test('counts in how many passes a test failed, with the order that failed first', () => {
  const { failures } = judgePasses(['a'], [pass(1, ran('a')), pass(2, ran('a', 'failed'), { status: 1 }), pass(3, ran('a'))]);
  assert.deepEqual(failures, [{ file: 'a', title: 'adds', line: 3, failed: 1, passes: 3, seed: 2, why: 'expected 1' }]);
});

test('counts passes in the order written apart, though they share no seed', () => {
  assert.equal(judgePasses(['a'], [pass(null, ran('a', 'failed'), { status: 1 }), pass(null, ran('a')), pass(null, ran('a', 'failed'), { status: 1 })]).failures[0].failed, 2);
});

test('is green when every pass ran every file without a failure', () => {
  assert.deepEqual(judgePasses(['a', 'b'], [pass(1, [...ran('a'), ...ran('b')])]), { failures: [], unfinished: [] });
});

test('fails a file in which no test ran', () => {
  const { failures } = judgePasses(['a', 'b'], [pass(1, ran('a'), { status: 1, output: 'No test files found' })]);
  assert.deepEqual(failures.map(({ file, why }) => [file, why]), [['b', 'no test ran in it: No test files found']]);
});

test('fails a run that an error outside every test reddened', () => {
  const late = { file: 'a', unhandled: true, errors: [{ message: 'window is not defined' }] };
  assert.equal(judgePasses(['a'], [pass(1, [...ran('a'), late], { status: 1 })]).failures[0].why, 'window is not defined');
  assert.match(judgePasses(['a'], [pass(1, ran('a'), { status: 1, output: 'worker lost' })]).failures[0].why, /every test passed: worker lost/);
});

test('fails a file that did not load', () => {
  const { failures } = judgePasses(['a'], [pass(1, [{ file: 'a', end: true, errors: [{ message: 'cannot find ./b' }] }], { status: 1 })]);
  assert.deepEqual([failures[0].file, failures[0].title, failures[0].why], ['a', '', 'cannot find ./b']);
});

test('names what the deadline cut and does not call it failed', () => {
  const { failures, unfinished } = judgePasses(['a', 'b'], [pass(1, [...ran('a'), ...ran('b')]), pass(2, ran('a'), { status: null, timedOut: true })]);
  assert.deepEqual(failures, []);
  assert.deepEqual(unfinished, [{ file: 'b', finished: 1 }]);
});
