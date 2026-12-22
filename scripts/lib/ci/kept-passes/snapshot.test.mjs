import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { it } from 'node:test';

import '../../test-git/own-git-config.mjs';
import { checkout, diskSnapshot } from './fixture-checkout.mjs';
import { hashFolder, repositorySnapshot } from './snapshot.mjs';

it('holds every file Git would see, changed or new, and none it ignores', () => checkout(({ root, write }) => {
  const git = (...args) => assert.equal(spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root }).status, 0);
  assert.equal(repositorySnapshot({ root }), null, 'no repository, so no key');
  git('init', '-q');
  git('add', '.');
  git('commit', '-qm', 'init');
  const before = repositorySnapshot({ root });
  assert.deepEqual(before.paths, diskSnapshot({ root }).paths);
  write('docs/note.md', 'changed, not staged\n');
  write('docs/new.md', 'untracked\n');
  write('out/index.html', 'ignored\n');
  const after = repositorySnapshot({ root });
  assert.deepEqual(after.paths.filter((path) => before.files.get(path) !== after.files.get(path)), ['docs/new.md', 'docs/note.md']);
  assert.notEqual(after.folderDigest('docs'), before.folderDigest('docs'));
  assert.equal(after.folderDigest('samples'), before.folderDigest('samples'));
  assert.equal(hashFolder(`${root}/nowhere`), null);
}));
