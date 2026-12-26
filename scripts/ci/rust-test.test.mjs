import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

import { NEXTEST_MISSING, nextestArgs, nextestInstalled, runLeavingNothing, withGitItself } from './rust-test.mjs';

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

    const place = realpathSync(mkdtempSync(path.join(tmpdir(), 'atlas-rust-test-')));
    const before = process.env.TMPDIR;
    said = '';
    process.env.TMPDIR = place;
    const running = run('until [ -e "$TMPDIR/go" ]; do sleep 0.02; done; mkdir "$TMPDIR/shut"; : > "$TMPDIR/shut/file"; chmod 000 "$TMPDIR/shut"');
    if (before === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = before;
    const folder = path.join(place, readdirSync(place)[0]);
    writeFileSync(path.join(folder, 'log'), '');
    const looksIn = spawn('/bin/sleep', ['60'], { cwd: folder, stdio: 'ignore' });
    const reads = spawn('/usr/bin/tail', ['-f', path.join(folder, 'log')], { stdio: 'ignore' });
    t.after(() => { looksIn.kill(); reads.kill(); chmodSync(path.join(folder, 'shut'), 0o700); });
    t.after(() => rmSync(place, { recursive: true }));
    writeFileSync(path.join(folder, 'go'), '');
    assert.equal(await running, 0, 'neither a stranger in the folder nor a folder that cannot be removed makes a run red');
    for (const other of [looksIn, reads]) assert.equal(other.exitCode ?? other.signalCode, null);
    assert.match(said, /^\[rust:test\] \S+ stays: .*\n$/);
  });

  it('gives the tests the Git behind the launcher, and leaves any other Git alone', { skip: process.platform === 'win32' }, (t) => {
    const place = realpathSync(mkdtempSync(path.join(tmpdir(), 'atlas-rust-test-')));
    t.after(() => rmSync(place, { recursive: true }));
    const program = (folder, text) => {
      mkdirSync(path.join(place, folder));
      writeFileSync(path.join(place, folder, 'git'), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
      return path.join(place, folder);
    };
    const itself = program('itself', 'exit 0');
    const launcher = program('launcher', `echo '${itself}'`);
    const lost = program('lost', `echo '${place}/gone'`);
    const own = program('own', 'exit 0');
    const pathFor = (folders, from) => withGitItself({ PATH: folders.join(':') }, { launcher: path.join(from, 'git'), platform: 'darwin' }).PATH;
    assert.equal(pathFor([place, launcher], launcher), [itself, place, launcher].join(':'));
    assert.equal(pathFor([own, launcher], launcher), [own, launcher].join(':'), 'a Git the person put first stays first');
    assert.equal(pathFor([lost], lost), lost, 'a launcher that names no program changes nothing');
    const env = { PATH: launcher };
    assert.equal(withGitItself(env, { launcher: path.join(launcher, 'git'), platform: 'linux' }), env);
  });

  it('takes a heavy slot of its own, and none inside a caller that holds one', { skip: process.platform === 'win32' }, (t) => {
    const place = realpathSync(mkdtempSync(path.join(tmpdir(), 'atlas-rust-test-')));
    t.after(() => rmSync(place, { recursive: true }));
    const slots = path.join(place, 'slots');
    writeFileSync(path.join(place, 'cargo'), '#!/bin/sh\n[ "$2" = --version ] || { echo "jobs $CARGO_BUILD_JOBS"; ls "$ATLAS_HEAVY_SLOTS_DIR" 2>/dev/null; exit 0; }\n');
    chmodSync(path.join(place, 'cargo'), 0o755);
    const { CI: _ci, ATLAS_HEAVY_LOCK_HELD: _held, CARGO_BUILD_JOBS: _jobs, ...clean } = process.env;
    const env = { ...clean, PATH: `${place}:${process.env.PATH}`, ATLAS_HEAVY_SLOTS_DIR: slots };
    const said = (extra) => spawnSync(process.execPath, ['scripts/ci/rust-test.mjs', '-p', 'x'], { env: { ...env, ...extra }, encoding: 'utf8' }).stdout;
    if (spawnSync('sh', ['-c', 'command -v lockf']).status === 0) assert.match(said({}), /^jobs \d+\n(?:.*\n)*slot-0\.json\n/);
    rmSync(slots, { recursive: true, force: true });
    assert.equal(said({ ATLAS_HEAVY_LOCK_HELD: '1' }), 'jobs \n');
  });

  it('starts the compile cache before the run has a temporary folder of its own', { skip: process.platform === 'win32' }, (t) => {
    const place = realpathSync(mkdtempSync(path.join(tmpdir(), 'atlas-rust-test-')));
    t.after(() => rmSync(place, { recursive: true }));
    const program = (name, text) => writeFileSync(path.join(place, name), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
    program('sccache', 'echo "cache in $TMPDIR" >> "$SAID"');
    program('cargo', '[ "$2" = --version ] || echo "cargo in $TMPDIR" >> "$SAID"');
    const said = path.join(place, 'said');
    const env = { ...process.env, PATH: `${place}:${process.env.PATH}`, TMPDIR: place, SAID: said, ATLAS_HEAVY_LOCK_HELD: '1' };
    assert.equal(spawnSync(process.execPath, ['scripts/ci/rust-test.mjs', '-p', 'x'], { env }).status, 0);
    const [cache, cargo] = readFileSync(said, 'utf8').split('\n');
    assert.equal(cache, `cache in ${place}`);
    assert.match(cargo, /^cargo in .+\/atlas-rust-\w+$/);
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
