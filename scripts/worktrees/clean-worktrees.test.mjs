import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { clearLanded, finishedWork, processPlaces } from '../lib/worktrees/finished-work.mjs';
import { makeGit } from '../landing/bundle-branches.mjs';
import { cleanWorktrees, sessionStartText } from './clean-worktrees.mjs';
import { git, lockFile, plantRepository, plantTarget, plantUnit, put } from './fixture-target.mjs';

for (const name of Object.keys(process.env)) if (name.startsWith('GIT_')) delete process.env[name];
const onMac = { skip: process.platform !== 'darwin' && 'the lock is taken with lockf, which is macOS\'s' };
const noList = { skip: processPlaces() === null && 'lsof does not answer here, so everything is kept' };
const LATER = Date.now() + 4 * 60 * 60 * 1000;

let planted;
let main;
beforeEach(() => {
  planted = plantRepository(lockFile('serde@1.0.0'));
  main = planted.main;
  git(main, 'update-ref', 'refs/remotes/origin/main', 'main');
});
afterEach(() => rmSync(planted.scratch, { recursive: true, force: true }));

function tree(name, { commits = true } = {}) {
  const folder = path.join(planted.scratch, name);
  git(main, 'worktree', 'add', '-q', '-b', `feat/${name}`, folder);
  if (commits) commit(folder, name);
  return folder;
}
function commit(folder, name) {
  put(folder, `${name}.md`, name);
  git(folder, 'add', '.');
  git(folder, 'commit', '-qm', name);
}
function land(branch) {
  git(main, 'merge', '-q', '--no-ff', '-m', `Merge branch '${branch}'`, branch);
  git(main, 'update-ref', 'refs/remotes/origin/main', 'main');
}
const branches = () => git(main, 'for-each-ref', '--format=%(refname:short)', 'refs/heads').split('\n');
async function clean(args = ['--apply'], options = {}) {
  const lines = [];
  await cleanWorktrees(args, { cwd: main, now: LATER, places: [], io: { log: (line) => lines.push(line) }, ...options });
  return lines.join('\n');
}

describe('worktrees:clean removes', noList, () => {
  it('a worktree and its branch once origin/main holds them, and a merged branch without a worktree', async () => {
    const done = tree('done');
    land('feat/done');
    git(main, 'branch', 'feat/loose');
    assert.match(await clean([]), /would remove .*done \(worktree\): 1 folder, .* GB; origin\/main holds feat\/done @/);
    assert.equal(existsSync(done), true, 'a list changes nothing');
    assert.deepEqual(branches(), ['feat/done', 'feat/loose', 'main']);
    assert.match(await clean(), /free on this disk: .* GB before, .* GB after/);
    assert.equal(existsSync(done), false);
    assert.deepEqual(branches(), ['main']);
  });

  it('a worktree whose head another branch holds, and keeps its branch', async () => {
    const slice = tree('slice');
    git(main, 'branch', 'integration/topic', 'feat/slice');
    assert.match(await clean(), /branch integration\/topic holds its head/);
    assert.equal(existsSync(slice), false);
    assert.deepEqual(branches(), ['feat/slice', 'integration/topic', 'main']);
  });

  it('a worktree whose lock was left by a process that exited', async () => {
    const left = tree('left');
    land('feat/left');
    git(main, 'worktree', 'lock', '--reason', 'agent (pid 99999999)', left);
    await clean();
    assert.equal(existsSync(left), false);
  });

  it('the whole build output of a clean worktree nobody used for three hours, and not the worktree', onMac, async () => {
    const open = tree('open');
    const target = plantTarget(open);
    assert.match(await clean([], { now: Date.now() }), /keep .*open .*: committed, switched or built in the last 3 hours/);
    assert.match(await clean([]), /would remove .*open \(build output\): .*the worktree stays, only feat\/open holds/);
    assert.equal(existsSync(target), true);
    await clean();
    assert.deepEqual([target, path.join(open, 'open.md')].map(existsSync), [false, true]);
  });

  it('the stale units of a worktree in use lately, as worktrees:prune-builds does', onMac, async () => {
    const target = plantTarget(tree('fresh'));
    const stale = plantUnit(target, 'serde', 'a'.repeat(16), { daysOld: 30 });
    assert.match(await clean(['--apply'], { now: Date.now() }), /removed .*fresh \(debug\)/);
    assert.deepEqual([target, stale].map(existsSync), [true, false]);
  });
});

describe('worktrees:clean keeps', () => {
  async function keeps(folder, reason, options) {
    const target = plantTarget(folder);
    assert.match(await clean(['--apply'], options), reason);
    assert.equal(existsSync(target), true);
  }

  it('a worktree with an uncommitted or untracked file, though main holds its head', async () => {
    const dirty = tree('dirty');
    land('feat/dirty');
    writeFileSync(path.join(dirty, 'new.md'), 'not committed');
    await keeps(dirty, /keep .*dirty .*uncommitted or untracked/);
  });

  it('a worktree a process stands in, and every one when the system does not say', async () => {
    const busy = tree('busy');
    land('feat/busy');
    await keeps(busy, /keep .*busy .*a process runs in it: zsh \(pid 7\)/, { places: [{ pid: '7', name: 'zsh', place: path.join(busy, 'src-tauri') }] });
    await keeps(busy, /the system did not say/, { places: null });
  });

  it('a worktree locked by hand or by a live process, and one another worktree stands in', async () => {
    const locked = tree('locked');
    land('feat/locked');
    git(main, 'worktree', 'lock', '--reason', 'kept by hand', locked);
    await keeps(locked, /keep .*locked .*kept by hand/);
    git(main, 'worktree', 'unlock', locked);
    git(main, 'worktree', 'lock', '--reason', `agent (pid ${process.pid})`, locked);
    await keeps(locked, /locked by a running process/);
    git(main, 'worktree', 'unlock', locked);
    git(main, 'worktree', 'add', '-q', '-b', 'feat/inner', path.join(locked, '.claude/worktrees/inner'));
    await keeps(locked, /another worktree stands in it/);
  });

  it('a worktree and a branch just made for new work, which look finished', async () => {
    const started = tree('started', { commits: false });
    git(main, 'branch', 'feat/next');
    await keeps(started, /keep .*started .*in the last 3 hours/, { now: Date.now() });
    assert.deepEqual(branches(), ['feat/next', 'feat/started', 'main']);
  });

  it('a branch and a detached head whose commits main lacks, a squashed copy included', async () => {
    const squashed = tree('squashed');
    git(main, 'merge', '-q', '--squash', 'feat/squashed');
    git(main, 'commit', '-qm', 'the same change under another commit');
    git(main, 'update-ref', 'refs/remotes/origin/main', 'main');
    assert.match(await clean(), /keep .*squashed .*only feat\/squashed holds/);
    git(squashed, 'switch', '-q', '--detach');
    commit(squashed, 'detached');
    assert.match(await clean(), /only its detached head holds/);
    assert.match(await clean(), /keep 1 branch\(es\), origin\/main does not hold it: feat\/squashed/);
    assert.equal(existsSync(squashed), true);
  });

  it('the main checkout with its build output, and main, whatever it has checked out', async () => {
    const stale = plantUnit(plantTarget(main), 'serde', 'a'.repeat(16), { daysOld: 30 });
    git(main, 'switch', '-q', '--detach');
    await clean();
    assert.equal(existsSync(stale), true);
    assert.deepEqual(branches(), ['main']);
  });

  it('what a process entered after the list was read', noList, async () => {
    const late = tree('late');
    land('feat/late');
    const child = spawn(process.execPath, ['-e', 'console.log(1); setInterval(() => {}, 1000)'], { cwd: late });
    try {
      await new Promise((resolve) => { child.stdout.once('data', resolve); });
      assert.match(await clean(), new RegExp(`skipped, a process runs in it: .*\\(pid ${child.pid}\\).*late`));
    } finally {
      child.kill();
      await new Promise((resolve) => { child.once('exit', resolve); });
    }
    assert.equal(existsSync(late), true);
  });
});

describe('what a landing clears', noList, () => {
  const cleared = (branch) => {
    const lines = [];
    clearLanded(makeGit(main), branch, (line) => lines.push(line));
    return lines.join('\n');
  };

  it('its branch and worktree at once, however lately used, and no other', () => {
    const [mine, theirs] = [tree('mine'), tree('theirs')];
    land('feat/mine');
    land('feat/theirs');
    assert.match(cleared('feat/mine'), /^cleared feat\/mine and its worktree .*mine$/);
    assert.deepEqual([mine, theirs].map(existsSync), [false, true]);
    assert.deepEqual(branches(), ['feat/theirs', 'main']);
    assert.equal(cleared('feat/mine'), '', 'a branch this computer lacks says nothing');
  });

  it('the slices an integration branch merged, and names one that moved since', () => {
    const [one, two] = [tree('one'), tree('two')];
    const topic = tree('topic');
    for (const slice of ['one', 'two']) git(topic, 'merge', '-q', '--no-ff', '-m', `Merge branch 'feat/${slice}'`, `feat/${slice}`);
    land('feat/topic');
    commit(two, 'later');
    const said = cleared('feat/topic');
    assert.match(said, /cleared feat\/topic /);
    assert.match(said, /cleared feat\/one /);
    assert.match(said, /kept feat\/two .*only feat\/two holds/);
    assert.deepEqual([one, two, topic].map(existsSync), [false, true, false]);
  });

  it('nothing before main holds the branch', () => {
    const early = tree('early');
    assert.match(cleared('feat/early'), /^kept .*not provably landed/);
    assert.equal(existsSync(early), true);
  });

  describe('when it was started from that worktree', () => {
    /** `pnpm pr:land` run in the worktree of `feat/<name>`, `through` a command that stands there too. */
    const landFrom = (name, through = []) => {
      const folder = tree(name);
      land(`feat/${name}`);
      const library = new URL('../lib/worktrees/finished-work.mjs', import.meta.url).href;
      const git = new URL('../landing/bundle-branches.mjs', import.meta.url).href;
      put(planted.scratch, 'pr-land.mjs', `import { clearLanded } from '${library}';
        import { makeGit } from '${git}';
        process.chdir(${JSON.stringify(main)});
        clearLanded(makeGit(process.cwd()), 'feat/${name}', console.log);`);
      // Named as the real one is, since a process is known by its command line.
      put(planted.scratch, 'pnpm', `const { status } = require('node:child_process').spawnSync(process.execPath, [${JSON.stringify(path.join(planted.scratch, 'pr-land.mjs'))}], { stdio: 'inherit' });
        process.exitCode = status;`);
      const [program, ...args] = [...through, process.execPath, path.join(planted.scratch, 'pnpm'), 'pr:land', '7'];
      const { status, stdout, stderr } = spawnSync(program, args, { cwd: folder, encoding: 'utf8' });
      return { folder, status, said: stdout + stderr };
    };

    it('clears it, since only its own pnpm stands there, and ends well without its folder', () => {
      const { folder, status, said } = landFrom('here');
      assert.match(said, /^cleared feat\/here and its worktree .*here\n$/);
      assert.deepEqual([status, existsSync(folder)], [0, false]);
    });

    it('keeps it while the shell or the agent session that started it stands there', () => {
      const shell = landFrom('shell', ['/bin/sh', '-c', '"$@"; exit $?', 'sh']);
      assert.match(shell.said, /^kept feat\/shell .*a process runs in it: .*sh \(pid/);
      // A session keeps the command it was given in its own command line.
      const session = landFrom('session', [process.execPath, '-e', 'process.exitCode = require("node:child_process").spawnSync(process.argv[1], process.argv.slice(2), { stdio: "inherit" }).status']);
      // Linux names a Node process by its main thread, so only the shell above is asked for by name.
      assert.match(session.said, /^kept feat\/session .*a process runs in it: \S+ \(pid \d+\)/);
      assert.deepEqual([shell, session].map(({ status, folder }) => [status, existsSync(folder)]), [[0, true], [0, true]]);
    });
  });
});

it('finds a process by its folder on this computer', noList, async () => {
  assert.ok(processPlaces()?.some(({ pid, place }) => Number(pid) === process.pid && place === process.cwd()));
});

it('speaks at session start only when something lies idle', () => {
  tree('idle');
  land('feat/idle');
  const rows = (now) => finishedWork(makeGit(main), { quick: true, places: [], now });
  assert.equal(sessionStartText(rows(Date.now()), '9 GB'), '');
  assert.match(sessionStartText(rows(LATER), '9 GB'), /1 finished worktree\(s\) and 0 build folder\(s\).*9 GB free/);
});

it('refuses an argument it does not know', async () => {
  await assert.rejects(clean(['--aply']), /unknown argument --aply/);
});
