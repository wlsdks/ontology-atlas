import assert from 'node:assert/strict';
import test from 'node:test';

import { comparableBranch, lastGreenCommit } from './plan-base.mjs';

test("a run of main compares with the newest green commit it contains", () => {
  const [newest, older, oldest] = ['c', 'b', 'a'].map((letter) => letter.repeat(40));
  const contains = (...commits) => (commit) => commits.includes(commit);
  const greens = [newest, older, oldest].join(' ');
  assert.equal(lastGreenCommit(greens, contains(newest, older, oldest)), newest);
  assert.equal(lastGreenCommit(greens, contains(older, oldest)), older, 'a run of a later commit covers nothing here');
  assert.equal(lastGreenCommit(greens, contains()), null);
  for (const unread of [undefined, '', ' ', 'HEAD', 'abc123', 'A'.repeat(40), '0'.repeat(40), `$(id) ${'z'.repeat(40)}`]) assert.equal(lastGreenCommit(unread, () => true), null, unread);
});

test('a manual run compares only with a plain branch name', () => {
  assert.equal(comparableBranch('main'), 'main');
  assert.equal(comparableBranch('feat/map-focus_2.1'), 'feat/map-focus_2.1');
  assert.equal(comparableBranch(''), null);
  assert.equal(comparableBranch('-rf'), null, 'a leading dash could read as an option');
  assert.equal(comparableBranch('a..b'), null, 'a range is not a branch');
  assert.equal(comparableBranch('main; rm -rf /'), null);
  assert.equal(comparableBranch('a'.repeat(201)), null);
  assert.equal(comparableBranch('a'.repeat(200)), 'a'.repeat(200));
});
