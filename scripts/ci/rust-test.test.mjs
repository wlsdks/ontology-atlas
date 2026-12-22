import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { NEXTEST_MISSING, nextestArgs, nextestInstalled, withoutOwnGitSettings } from './rust-test.mjs';

describe('pnpm rust:test', () => {
  it('fails with one line naming the install command when cargo-nextest is missing', () => {
    assert.equal(nextestInstalled({ error: new Error('spawn cargo ENOENT') }), false);
    assert.equal(nextestInstalled({ status: 101 }), false, 'cargo answers 101 for an unknown subcommand');
    assert.equal(nextestInstalled({ status: 0 }), true);
    assert.equal(NEXTEST_MISSING.split('\n').length, 1);
    assert.match(NEXTEST_MISSING, /brew install cargo-nextest/);
    assert.match(NEXTEST_MISSING, /cargo install cargo-nextest --locked/);
  });

  it('runs nextest on the workspace manifest with the caller\'s selection, a leading -- dropped', () => {
    assert.deepEqual(nextestArgs(['--', '-p', 'vault-index']), ['nextest', 'run', '--manifest-path', 'src-tauri/Cargo.toml', '-p', 'vault-index']);
    assert.deepEqual(nextestArgs(['--workspace']), ['nextest', 'run', '--manifest-path', 'src-tauri/Cargo.toml', '--workspace']);
  });

  it('keeps a global ignore file of this computer out of the tests', () => {
    const folder = mkdtempSync(join(tmpdir(), 'rust-test-'));
    try {
      const own = join(folder, 'own');
      mkdirSync(join(own, 'git'), { recursive: true });
      writeFileSync(join(own, 'git', 'ignore'), '.env\n');
      const env = { ...process.env, XDG_CONFIG_HOME: own };
      delete env.GIT_DIR;
      const repository = join(folder, 'repository');
      execFileSync('git', ['init', '-q', repository], { env });
      const ignored = (settings) => spawnSync('git', ['check-ignore', '-q', '.env'], { cwd: repository, env: settings }).status === 0;
      assert.equal(ignored(env), true);
      assert.equal(ignored(withoutOwnGitSettings(env, join(folder, 'empty'))), false);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('installs in every CI job the nextest release the repository requires', () => {
    const config = readFileSync('src-tauri/.config/nextest.toml', 'utf8');
    const required = /^nextest-version = \{ required = "([^"]+)" \}$/m.exec(config)?.[1];
    assert.ok(required, 'src-tauri/.config/nextest.toml declares no required nextest version');
    const action = readFileSync('.github/actions/install-cargo-nextest/action.yml', 'utf8');
    assert.deepEqual([...action.matchAll(/NEXTEST_VERSION: (\S+)/g)].map((match) => match[1]), [required]);
    for (const name of ['linux-check.yml', 'windows-beta-check.yml']) {
      const workflow = readFileSync(`.github/workflows/${name}`, 'utf8');
      assert.doesNotMatch(workflow, /NEXTEST_VERSION|cargo-nextest\.tgz/, `${name} installs nextest itself`);
      assert.match(workflow, /uses: \.\/\.github\/actions\/install-cargo-nextest\n/, `${name} installs no nextest`);
    }
  });
});
