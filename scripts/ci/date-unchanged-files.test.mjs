import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { dateUnchangedFiles } from './date-unchanged-files.mjs';

test('a file that is as the commit had it gets an old time, and every other one the present', () => {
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
    mkdirSync(path.join(root, 'watched'));
    for (const file of ['stays.txt', 'goes.txt']) writeFileSync(path.join(root, 'watched', file), file);
    symlinkSync('same.rs', path.join(root, 'link.rs'));
    const built = commit();
    writeFileSync(path.join(root, 'edited.rs'), 'other');
    git('mv', 'moved.rs', 'elsewhere.rs');
    writeFileSync(path.join(root, 'added.rs'), 'added');
    git('rm', '-q', 'watched/goes.txt');
    commit();
    writeFileSync(path.join(root, 'unsaved.rs'), 'written over by a step');
    writeFileSync(path.join(root, 'untracked.rs'), 'made by a step');

    // The checkout was before main saved its build, and this step runs after it.
    const checkout = new Date(Date.now() - 60_000);
    const saved = Date.now() - 30_000;
    const files = readdirSync(root).filter((name) => name !== '.git');
    const checkOut = () => [...files, 'watched/stays.txt'].forEach((name) => utimesSync(path.join(root, name), checkout, checkout));
    const isNew = (file) => lstatSync(path.join(root, file)).mtimeMs > saved;

    checkOut();
    assert.equal(dateUnchangedFiles(root, built), 4);
    assert.deepEqual(['same.rs', 'link.rs', 'with space.rs', 'watched/stays.txt'].filter((file) => !isOld(file)), []);
    assert.deepEqual(['edited.rs', 'elsewhere.rs', 'added.rs', 'unsaved.rs', 'untracked.rs', 'watched'].filter((file) => !isNew(file)), []);
    for (const unusable of ['', 'main', 'f'.repeat(40)]) {
      checkOut();
      assert.equal(dateUnchangedFiles(root, unusable), null, unusable);
      assert.deepEqual([...files.filter((name) => name !== 'link.rs'), 'watched/stays.txt'].filter((file) => !isNew(file)), [], `an unusable commit must leave no file older than the build: ${unusable}`);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
