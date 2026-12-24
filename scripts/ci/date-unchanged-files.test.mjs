import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lstatSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { dateUnchangedFiles } from './date-unchanged-files.mjs';

test('only the tracked files that are as the commit had them get an old time', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'date-files-'));
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } }).trim();
  const commit = () => {
    git('add', '.');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'files');
    return git('rev-parse', 'HEAD');
  };
  const isOld = (file) => lstatSync(path.join(root, file)).mtime.getUTCFullYear() === 2000;
  try {
    git('init', '-q');
    for (const file of ['same.rs', 'edited.rs', 'moved.rs', 'unsaved.rs', 'with space.rs']) writeFileSync(path.join(root, file), file);
    symlinkSync('same.rs', path.join(root, 'link.rs'));
    const built = commit();
    writeFileSync(path.join(root, 'edited.rs'), 'other');
    git('mv', 'moved.rs', 'elsewhere.rs');
    writeFileSync(path.join(root, 'added.rs'), 'added');
    commit();
    writeFileSync(path.join(root, 'unsaved.rs'), 'written over by a step');
    writeFileSync(path.join(root, 'untracked.rs'), 'made by a step');

    assert.equal(dateUnchangedFiles(root, built), 3);
    assert.deepEqual(['same.rs', 'link.rs', 'with space.rs'].filter((file) => !isOld(file)), []);
    assert.deepEqual(['edited.rs', 'elsewhere.rs', 'added.rs', 'unsaved.rs', 'untracked.rs'].filter(isOld), []);
    for (const unusable of ['', 'main', 'f'.repeat(40)]) assert.equal(dateUnchangedFiles(root, unusable), null, unusable);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
