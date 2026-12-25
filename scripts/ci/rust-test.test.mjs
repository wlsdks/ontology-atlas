import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { NEXTEST_MISSING, nextestArgs, nextestInstalled, runLeavingNothing } from './rust-test.mjs';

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

  it('fails for a program that outlives the run in its folder, ends it, and leaves one of another run alone', { skip: process.platform === 'win32' }, async (t) => {
    let said = '';
    const run = (script) => runLeavingNothing('/bin/sh', ['-c', script], { error: { write: (text) => { said += text; } }, timeToEndMs: 200, stdio: 'ignore' });
    const other = spawn('/bin/sh', ['-c', 'exec sleep 60'], { stdio: 'ignore' });
    t.after(() => other.kill());
    const standIn = 'cd "$TMPDIR"; echo "while :; do sleep 0.05; done" > stand-in.sh; ';
    assert.equal(await run('exit 0'), 0);
    assert.equal(said, '');
    assert.equal(await run(`${standIn} /bin/sh "$TMPDIR/stand-in.sh" & exit 0`), 1);
    const [, pid, file] = /^ {2}(\d+): \/bin\/sh (\S+)$/m.exec(said);
    assert.throws(() => process.kill(Number(pid), 0), { code: 'ESRCH' });
    assert.equal(existsSync(file), false);
    said = '';
    assert.equal(await run(`${standIn} (exec sleep 61) & exit 3`), 3, 'the run\'s own failure stays');
    assert.match(said, /\d+: sleep 61$/m, 'known by the folder it works in');
    assert.equal(other.exitCode ?? other.signalCode, null);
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
