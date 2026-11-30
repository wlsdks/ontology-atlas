import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { SESSION_CACHE_MINUTES, readFreshCache, sessionStartText } from './main-health.mjs';

const SCRIPT = resolve(fileURLToPath(new URL('./main-health.mjs', import.meta.url)));

describe('main health at session start', () => {
  it('says nothing while main is green, so a healthy session carries no extra context', () => {
    assert.equal(sessionStartText([]), '');
  });

  it('lists every warning under one heading', () => {
    const text = sessionStartText(['the nightly browser run on main failed', 'the post-merge full Checks run on main failed']);
    assert.match(text, /^## main's health/);
    assert.match(text, /^- the nightly browser run on main failed$/m);
    assert.match(text, /^- the post-merge full Checks run on main failed$/m);
  });

  it('reuses an answer younger than the cache age and asks again after it', () => {
    const folder = mkdtempSync(join(tmpdir(), 'main-health-'));
    try {
      const cache = join(folder, 'main-health.md');
      writeFileSync(cache, 'kept');
      const now = Date.now();
      assert.equal(readFreshCache(cache, now), 'kept');
      const stale = (now - (SESSION_CACHE_MINUTES + 1) * 60_000) / 1000;
      utimesSync(cache, stale, stale);
      assert.equal(readFreshCache(cache, now), null);
      assert.equal(readFreshCache(join(folder, 'missing.md'), now), null);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('prints the answer kept in the shared Git folder without asking GitHub', () => {
    const repo = mkdtempSync(join(tmpdir(), 'main-health-repo-'));
    try {
      assert.equal(spawnSync('git', ['init', '-q'], { cwd: repo }).status, 0);
      mkdirSync(join(repo, '.git', 'atlas'), { recursive: true });
      writeFileSync(join(repo, '.git', 'atlas', 'main-health.md'), "## main's health (read before starting work)\n\n- red night\n");
      // Git alone on PATH, no `gh`: a fresh cache must be enough.
      const bin = join(repo, 'bin');
      mkdirSync(bin);
      symlinkSync(spawnSync('git', ['--exec-path'], { encoding: 'utf8' }).stdout.trim() + '/git', join(bin, 'git'));
      const run = spawnSync(process.execPath, [SCRIPT, '--session-start'], { cwd: repo, encoding: 'utf8', env: { PATH: bin } });
      assert.equal(run.status, 0);
      assert.match(run.stdout, /^- red night$/m);
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });

  it('stays silent and exits 0 when it cannot ask GitHub', () => {
    const repo = mkdtempSync(join(tmpdir(), 'main-health-repo-'));
    try {
      assert.equal(spawnSync('git', ['init', '-q'], { cwd: repo }).status, 0);
      const run = spawnSync(process.execPath, [SCRIPT, '--session-start'], {
        cwd: repo, encoding: 'utf8', env: { PATH: process.env.PATH, GH_HOST: 'unreachable.invalid', GH_TOKEN: 'none' },
      });
      assert.equal(run.status, 0);
      assert.equal(run.stdout, '');
    } finally {
      rmSync(repo, { recursive: true, force: true });
    }
  });
});
