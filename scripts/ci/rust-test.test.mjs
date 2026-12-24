import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { NEXTEST_MISSING, nextestArgs, nextestInstalled } from './rust-test.mjs';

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

  it('installs in every CI job the nextest release the repository requires', () => {
    const config = readFileSync('src-tauri/.config/nextest.toml', 'utf8');
    const required = /^nextest-version = \{ required = "([^"]+)" \}$/m.exec(config)?.[1];
    assert.ok(required, 'src-tauri/.config/nextest.toml declares no required nextest version');
    const action = readFileSync('.github/actions/install-cargo-nextest/action.yml', 'utf8');
    assert.deepEqual([...action.matchAll(/NEXTEST_VERSION: (\S+)/g)].map((match) => match[1]), [required]);
    const workflow = readFileSync('.github/workflows/windows-beta-check.yml', 'utf8');
    assert.doesNotMatch(workflow, /NEXTEST_VERSION|cargo-nextest\.tgz/, 'a job installs nextest itself');
    const jobs = workflow.split(/\n(?= {2}[a-z][\w-]*:\n)/).filter((job) => job.includes('cargo nextest run'));
    assert.equal(jobs.length, 4);
    for (const job of jobs) assert.match(job, /uses: \.\/\.github\/actions\/install-cargo-nextest\n/, `${job.split('\n')[0]} installs no nextest`);
  });
});
