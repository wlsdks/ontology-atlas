import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { giveOwnGitHome } from '../../lib/test-git/own-git-config.mjs';
import { failFirst, findingLines, summaryLine } from './fail-first.mjs';
import { cleanEnv } from './old-worktree.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const COMMAND = join(HERE, 'fail-first.mjs');
const MODULES = resolve(HERE, '..', '..', '..', 'node_modules');
const folders = [];

function folder(prefix) {
  const made = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  folders.push(made);
  return made;
}

giveOwnGitHome();
const env = cleanEnv(process.env);

/** A repository whose `commit(subject, files)` writes the files (`null` deletes one) and commits. */
function repository() {
  const root = folder('fail-first-repo-');
  const git = (...args) => execFileSync('git', ['-c', 'user.email=fixture@example.com', '-c', 'user.name=fixture', '-c', 'commit.gpgsign=false', ...args], { cwd: root, env, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  symlinkSync(MODULES, join(root, 'node_modules'));
  writeFileSync(join(root, '.git', 'info', 'exclude'), 'node_modules\n');
  const commit = (subject, files) => {
    for (const [file, body] of Object.entries(files)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      if (body === null) rmSync(join(root, file));
      else writeFileSync(join(root, file), body);
    }
    git('add', '.');
    git('commit', '-q', '-m', subject);
    return git('rev-parse', 'HEAD').trim();
  };
  return { root, git, commit };
}

const nodeTest = (...cases) => `import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { add } from './sum.mjs';\n${cases.join('\n')}\n`;
const verdicts = (report) => Object.fromEntries(report.tests.map((row) => [row.title, row.verdict]));

let repo;
let report;

before(async () => {
  repo = repository();
  repo.commit('chore: start', {
    'vitest.config.ts': "export default { test: { include: ['src/**/*.test.ts'] } };\n",
    'scripts/sum.mjs': 'export const add = (a, b) => a - b;\n',
    'scripts/sum.test.mjs': nodeTest("test('adds nothing', () => assert.equal(add(1, 0), 1));"),
    'src/name.ts': "export const greet = (name: string) => 'hi ' + name;\n",
  });
  repo.git('branch', 'base');
  repo.commit('fix(sum): add instead of subtract', {
    'scripts/sum.mjs': 'export const add = (a, b) => a + b;\nexport const twice = (a) => add(a, a);\n',
    'scripts/sum.test.mjs': nodeTest(
      "test('adds nothing', () => assert.equal(add(1, 0), 1));",
      "test('adds two', () => assert.equal(add(1, 2), 3));",
      "test('keeps zero', () => assert.equal(add(0, 0), 0));",
      "test('is broken here', () => assert.equal(add(1, 2), 99));",
    ),
    'scripts/twice.test.mjs': "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { twice } from './sum.mjs';\ntest('doubles', () => assert.equal(twice(2), 4));\n",
    'src-tauri/crates/one/Cargo.toml': '[package]\nname = "one"\n',
    'src-tauri/crates/one/src/lib.rs': '#[test]\nfn counts_one() {}\n',
    'tests/e2e/sum.spec.ts': "import { test } from '@playwright/test';\ntest('shows the sum', async () => {});\n",
  });
  repo.commit('feat(name): greet loudly', { 'src/name.ts': "export const greet = (name: string) => 'HI ' + name;\n" });
  repo.commit('fix(name): greet in a normal voice', {
    'src/name.ts': "export const greet = (name: string) => 'hi ' + name;\nexport const part = () => 'bye';\n",
    'src/name.test.ts': "import { expect, it } from 'vitest';\nimport { greet, part } from './name';\nit('greets quietly', () => { expect(greet('a')).toBe('hi a'); });\nit('names the person', () => { expect(greet('a')).toContain('a'); });\nit('says goodbye', () => { expect(part()).toBe('bye'); });\n",
  });
  repo.commit('fix(sum): test one more sum', { 'scripts/more.test.mjs': nodeTest("test('adds three', () => assert.equal(add(1, 3), 4));") });
  writeFileSync(join(repo.root, 'scripts/sum.mjs'), 'unsaved work\n');
  report = await failFirst({ base: 'base', cwd: repo.root, env });
});

after(() => folders.forEach((made) => rmSync(made, { recursive: true, force: true })));

test('tells a test that fails without the fix from one that passes and one that cannot load', () => {
  assert.deepEqual(verdicts(report), {
    'adds two': 'fails',
    'keeps zero': 'passes',
    'is broken here': 'unjudged',
    doubles: 'unloadable',
    'greets quietly': 'fails',
    'names the person': 'passes',
    'says goodbye': 'unloadable',
  });
});

test('names what it did not run, with the command that would', () => {
  assert.deepEqual(report.notChecked.map(({ kind, path, command }) => [kind, path, command]), [
    ['Rust', 'src-tauri/crates/one/src/lib.rs', 'pnpm rust:test -- -p one counts_one'],
    ['Playwright', 'tests/e2e/sum.spec.ts', 'pnpm build:unless-built && PLAYWRIGHT_STATIC=1 pnpm exec playwright test tests/e2e/sum.spec.ts'],
  ]);
  assert.deepEqual(report.testOnly.map((row) => row.subject), ['fix(sum): test one more sum']);
  assert.match(findingLines(report).join('\n'), /^holds without the fix too, .*: scripts\/sum\.test\.mjs:6 "keeps zero" \([0-9a-f]{10}\)$/m);
});

test('puts a fix that nothing shows first, and calls none that while a test of it was not judged', () => {
  const row = (commit, title, verdict, isNew) => ({ commit, subject: `fix: ${commit}`, path: 'a.test.ts', line: 1, title, verdict, why: '', isNew });
  const heads = (tests, notChecked = []) => findingLines({ tests, notChecked, testOnly: [] }).map((line) => line.split(/[,:(]/)[0].trim());
  const held = row('two', 'adapted', 'passes', false);
  assert.deepEqual(heads([row('one', 'sees it', 'fails', true), row('one', 'adapted', 'passes', false), row('one', 'keeps', 'passes', true), held]), [
    'no test fails without this fix', 'holds without the fix too', 'holds without the fix too',
  ]);
  assert.deepEqual(heads([held, row('two', 'new name', 'unloadable', true)]), ['asks for what the old code lacks']);
  assert.deepEqual(heads([held], [{ commit: 'two', parent: 'one', kind: 'Rust', path: 'a.rs', command: 'x' }]), ['not checked']);
});

test('leaves the caller their files, index and worktrees', () => {
  assert.equal(readFileSync(join(repo.root, 'scripts/sum.mjs'), 'utf8'), 'unsaved work\n');
  assert.equal(repo.git('status', '--porcelain'), ' M scripts/sum.mjs\n');
  assert.equal(repo.git('worktree', 'list', '--porcelain').match(/^worktree /gm).length, 1);
});

test('says a range without a fix has nothing to run', async () => {
  const head = repo.git('log', '--format=%H', '--grep=^feat').trim();
  const none = await failFirst({ base: `${head}^`, head, cwd: repo.root, env });
  assert.deepEqual([none.fixes, none.tests, findingLines(none)], [0, [], []]);
  assert.match(summaryLine(none), /no `fix:` commit/);
});

test('names every test it left out when the time is up', async () => {
  const late = await failFirst({ base: 'base', cwd: repo.root, env, limit: 0.001 });
  assert.deepEqual([...new Set(late.tests.map((row) => row.verdict))], ['left-out']);
  assert.equal(late.tests.length, report.tests.length);
});

test('removes its worktree when the run breaks half-way', async () => {
  const temporary = folder('fail-first-tmp-');
  const caller = process.env.TMPDIR;
  process.env.TMPDIR = temporary;
  try {
    let placed = [];
    const breakAtOnce = () => { placed = readdirSync(temporary); throw new Error('planted'); };
    await assert.rejects(failFirst({ base: 'base', cwd: repo.root, env, say: breakAtOnce }), /planted/);
    assert.equal(placed.length, 1, 'the worktree stood when the run broke');
  } finally {
    if (caller === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = caller;
  }
  assert.deepEqual(readdirSync(temporary), []);
  assert.equal(repo.git('worktree', 'list', '--porcelain').match(/^worktree /gm).length, 1);
});

test('removes what a run that was killed outright left behind', async () => {
  const gone = spawnSync(process.execPath, ['-e', '']).pid;
  const left = folder(`atlas-fail-first-${gone}-`);
  repo.git('worktree', 'add', '-q', '--detach', join(left, 'tree'), 'base');
  await failFirst({ base: 'base', cwd: repo.root, env, limit: 0.001 });
  assert.equal(existsSync(left), false);
  assert.equal(repo.git('worktree', 'list', '--porcelain').match(/^worktree /gm).length, 1);
});

test('Ctrl+C ends the running tests and removes the worktree', async (t) => {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const hanging = repository();
  hanging.commit('chore: start', { 'scripts/sum.mjs': 'export const add = () => 0;\n' });
  hanging.commit('fix: hang', {
    'scripts/sum.mjs': 'export const add = () => 1;\n',
    'scripts/hang.test.mjs': `import { connect } from 'node:net';\nimport { test } from 'node:test';\ntest('hangs', () => new Promise(() => { connect(${server.address().port}, '127.0.0.1'); }));\n`,
  });
  const temporary = folder('fail-first-tmp-');
  const child = spawn(process.execPath, [COMMAND, 'HEAD^'], { cwd: hanging.root, env: { ...env, TMPDIR: temporary }, stdio: 'ignore' });
  const exited = once(child, 'exit');
  const [socket] = await once(server, 'connection');
  t.after(() => socket.destroy());
  const died = once(socket.on('error', () => {}).resume(), 'close');
  assert.equal(readdirSync(temporary).length, 1);
  child.kill('SIGINT');
  assert.deepEqual(await exited, [130, null]);
  assert.deepEqual(readdirSync(temporary), []);
  await died;
  assert.equal(hanging.git('worktree', 'list', '--porcelain').match(/^worktree /gm).length, 1);
  assert.ok(existsSync(join(MODULES, 'vitest')), 'the borrowed node_modules is still whole');
});
