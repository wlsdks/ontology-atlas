import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createGit } from './landing-deps.mjs';

test('a landing brings a branch up to date and leaves a pull beside it nothing to merge', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'landing-fetch-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const [origin, clone] = [join(home, 'origin'), join(home, 'clone')];
  const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' }).trim();
  git(home, 'init', '-q', '-b', 'trunk', origin);
  git(origin, 'commit', '-q', '--allow-empty', '-m', 'one');
  git(origin, 'branch', 'work');
  git(home, 'clone', '-q', origin, clone);
  git(origin, 'commit', '-q', '--allow-empty', '-m', 'two');
  rmSync(join(clone, '.git', 'FETCH_HEAD'), { force: true });

  const landing = createGit(clone);
  assert.equal(landing.fetch(['trunk', 'work']), true);
  assert.equal(landing.prune(), true);

  assert.equal(git(clone, 'rev-parse', 'origin/trunk'), git(origin, 'rev-parse', 'trunk'));
  assert.equal(existsSync(join(clone, '.git', 'FETCH_HEAD')), false);
});
