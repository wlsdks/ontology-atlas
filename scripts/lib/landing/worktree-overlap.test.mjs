import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { formatWorktreeOverlaps, worktreeOverlaps } from './worktree-overlap.mjs';

const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));

/** One clone with a `main` checkout and two worktrees, `ours` and `theirs`, cut from it. */
function clone(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'atlas-worktrees-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const main = join(root, 'main');
  git(root, 'init', '-q', '-b', 'main', main);
  for (const [key, value] of [['user.name', 'Fixture'], ['user.email', 'fixture@example.invalid'], ['commit.gpgsign', 'false']]) git(main, 'config', key, value);
  const write = (cwd, file, body) => writeFileSync(join(cwd, file), body);
  const commit = (cwd, file, body) => { write(cwd, file, body); git(cwd, 'add', file); git(cwd, 'commit', '-q', '-m', file); };
  commit(main, 'shared.txt', 'one\n');
  commit(main, 'alone.txt', 'one\n');
  const [ours, theirs] = ['ours', 'theirs'].map((name) => {
    git(main, 'worktree', 'add', '-q', '-b', `feat/${name}`, join(root, name));
    return join(root, name);
  });
  return { main, ours, theirs, write, commit, git, seen: (cwd = ours) => worktreeOverlaps({ cwd, base: 'main' }) };
}

test('names the worktree that changes the same file, whether either side committed it', (t) => {
  const { ours, theirs, write, commit, seen } = clone(t);
  write(ours, 'shared.txt', 'ours\n');
  assert.deepEqual(seen(), []);
  write(theirs, 'shared.txt', 'theirs\n');
  assert.deepEqual(seen(), [{ path: theirs, branch: 'feat/theirs', files: ['shared.txt'] }]);
  commit(theirs, 'shared.txt', 'theirs\n');
  commit(ours, 'shared.txt', 'ours\n');
  assert.deepEqual(seen(), [{ path: theirs, branch: 'feat/theirs', files: ['shared.txt'] }]);
});

test('a new file both sides add counts before either adds it to Git', (t) => {
  const { ours, theirs, write, seen } = clone(t);
  write(ours, 'new.txt', 'ours\n');
  write(theirs, 'new.txt', 'theirs\n');
  assert.deepEqual(seen().map((row) => row.files), [['new.txt']]);
});

test('different files, and work main already holds, are no overlap', (t) => {
  const { main, ours, theirs, write, commit, git, seen } = clone(t);
  write(ours, 'shared.txt', 'ours\n');
  write(theirs, 'alone.txt', 'theirs\n');
  assert.deepEqual(seen(), []);
  git(theirs, 'checkout', '-q', '--', 'alone.txt');
  commit(theirs, 'shared.txt', 'landed\n');
  git(main, 'merge', '-q', '--ff-only', 'feat/theirs');
  assert.deepEqual(seen(), []);
});

test('a worktree behind main is not changing what main changed since', (t) => {
  const { main, ours, write, commit, seen } = clone(t);
  commit(main, 'shared.txt', 'main moved\n');
  write(ours, 'shared.txt', 'ours\n');
  assert.deepEqual(seen(), []);
});

test('a worktree in the middle of merging main is not changing what main brings', (t) => {
  const { main, ours, theirs, write, commit, git, seen } = clone(t);
  commit(theirs, 'alone.txt', 'theirs\n');
  commit(main, 'shared.txt', 'main moved\n');
  git(theirs, 'merge', '-q', '--no-commit', '--no-ff', 'main');
  write(ours, 'shared.txt', 'ours\n');
  assert.deepEqual(seen(), []);
});

test('a worktree whose folder is gone is passed over', (t) => {
  const { ours, theirs, write, commit, seen } = clone(t);
  write(ours, 'shared.txt', 'ours\n');
  commit(theirs, 'shared.txt', 'theirs\n');
  rmSync(theirs, { recursive: true });
  assert.deepEqual(seen(), []);
});

test('inside a Git hook each worktree still answers for itself', (t) => {
  const { main, ours, write, seen } = clone(t);
  write(ours, 'shared.txt', 'ours\n');
  process.env.GIT_DIR = join(main, '.git', 'worktrees', 'ours');
  process.env.GIT_WORK_TREE = ours;
  t.after(() => { delete process.env.GIT_DIR; delete process.env.GIT_WORK_TREE; });
  assert.deepEqual(seen(), []);
});

test('the notice names branch, folder and the first files, and is empty without an overlap', () => {
  assert.equal(formatWorktreeOverlaps([]), '');
  const text = formatWorktreeOverlaps([{ path: '/w/theirs', branch: 'feat/theirs', files: ['a', 'b', 'c', 'd', 'e'] }]);
  assert.match(text, /feat\/theirs \(\/w\/theirs\) 5 files: a, b, c, and 2 more\n$/);
});
