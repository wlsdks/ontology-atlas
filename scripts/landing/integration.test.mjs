import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';

import '../lib/test-git/own-git-config.mjs';
import { runSuggestFocusedChecks } from '../ci/suggest-focused-checks.mjs';
import { makeGit } from './bundle-branches.mjs';
import { add, components, installAfterMerge, integrationBranch, MAX_SLICES, prBody, prunePlanFor, runIntegration, start, WORKTREE_SETUP } from './integration.mjs';

const NOW = new Date(2026, 10, 21);

/** A main checkout with a bare origin, so pushes and `origin/main` behave as in the repository. */
function fixture(fn) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'atlas-integration-')));
  const bare = `${root}-origin.git`;
  const at = (dir) => (...argv) => execFileSync('git', argv, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const sh = at(root);
  const commitIn = (dir, file, body, message) => {
    writeFileSync(join(dir, file), body);
    at(dir)('add', file);
    at(dir)('commit', '-q', '-m', message);
  };
  try {
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]);
    sh('init', '-q', '-b', 'main');
    commitIn(root, 'shared.txt', 'one\ntwo\nthree\n', 'base');
    sh('remote', 'add', 'origin', bare);
    sh('push', '-q', '-u', 'origin', 'main');
    const slice = (name, file, body) => {
      sh('branch', name, 'origin/main');
      const dir = join(root, '.claude', 'worktrees', name.replace(/\//g, '-'));
      sh('worktree', 'add', '-q', dir, name);
      commitIn(dir, file, body, `${name}: one`);
      commitIn(dir, `${file}.note`, 'n\n', `${name}: two`);
      return { dir, head: at(dir)('rev-parse', 'HEAD') };
    };
    fn({ root, bare, sh, at, commitIn, slice, git: makeGit(root) });
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(bare, { recursive: true, force: true });
  }
}

const idle = () => 0;

test('the integration branch is named for its topic and the local date, and refuses a path-like topic', () => {
  assert.equal(integrationBranch('library-sources', NOW), 'integration/library-sources-2026-11-21');
  assert.throws(() => integrationBranch('Library/Sources', NOW), /lowercase words joined by hyphens/);
});

test('start branches from origin/main in its own worktree, pushes it and installs that worktree', () => fixture(({ root, sh, bare }) => {
  const ran = [];
  const { branch, path } = start(makeGit(root), 'topic', { now: NOW, exec: (command, cwd) => { ran.push([command, cwd]); return 0; } });
  assert.deepEqual(ran, [['pnpm install --frozen-lockfile --offline', path], ['pnpm messages:build', path]]);
  assert.equal(branch, 'integration/topic-2026-11-21');
  assert.equal(path, join(root, '.claude', 'worktrees', 'integration-topic'));
  assert.equal(execFileSync('git', ['--git-dir', bare, 'rev-parse', branch], { encoding: 'utf8' }).trim(), sh('rev-parse', 'origin/main'));
}));

test('add merges a slice with --no-ff even when a fast-forward was possible, keeping every slice commit', () => fixture(({ root, at, slice }) => {
  const { path } = start(makeGit(root), 'topic', { now: NOW, exec: idle });
  const a = slice('feat/a', 'a.txt', 'a\n');
  const result = add(makeGit(path), 'feat/a');
  assert.equal(result.state, 'merged');
  const [, first, second] = at(path)('rev-list', '--parents', '-n', '1', 'HEAD').split(' ');
  assert.equal(second, a.head, 'the merge commit names the slice head as its second parent');
  assert.notEqual(first, a.head, 'a fast-forward would have made the slice head HEAD itself');
  for (const sha of at(a.dir)('rev-list', 'origin/main..HEAD').split('\n')) {
    assert.equal(at(path)('merge-base', '--is-ancestor', sha, 'HEAD'), '', 'each slice commit is in the integration history');
  }
  assert.deepEqual(result.paths.sort(), ['a.txt', 'a.txt.note']);
  assert.equal(add(makeGit(path), 'feat/a').state, 'merged', 'run again right after, it continues to checks');
  writeFileSync(join(path, 'fix.txt'), 'fix\n');
  at(path)('add', 'fix.txt');
  at(path)('commit', '-q', '-m', 'fix: the merged tree');
  const again = add(makeGit(path), 'feat/a');
  assert.equal(again.state, 'merged', 'a fix commit after the merge still re-runs the slice checks');
  assert.deepEqual(again.paths.sort(), ['a.txt', 'a.txt.note', 'fix.txt']);
}));

test('add aborts a merge that fails without a conflict and names the reason', () => fixture(({ root, at, slice }) => {
  const { path } = start(makeGit(root), 'topic', { now: NOW, exec: idle });
  slice('feat/a', 'a.txt', 'a\n');
  const hook = resolve(path, at(path)('rev-parse', '--git-path', 'hooks/pre-merge-commit'));
  mkdirSync(dirname(hook), { recursive: true });
  writeFileSync(hook, '#!/bin/sh\necho refused by a hook >&2\nexit 1\n', { mode: 0o755 });
  assert.throws(() => add(makeGit(path), 'feat/a'), /failed and was aborted: .*refused by a hook/s);
  assert.ok(!existsSync(resolve(path, at(path)('rev-parse', '--git-path', 'MERGE_HEAD'))), 'no merge is left in progress');
  assert.equal(at(path)('status', '--porcelain', '--untracked-files=no'), '');
}));

test('pr checks every path the integration branch changed, untracked files aside', () => fixture(({ root, slice }) => {
  const { path } = start(makeGit(root), 'topic', { now: NOW, exec: idle });
  slice('feat/a', 'a.txt', 'a\n');
  add(makeGit(path), 'feat/a');
  writeFileSync(join(path, 'scratch.txt'), 'not part of the branch\n');
  const ran = [];
  const status = runIntegration(['pr', '--title=chore: topic'], { cwd: path, io: { log() {} }, exec: (command) => { ran.push(command); return 1; } });
  assert.equal(status, 1);
  assert.deepEqual(ran, ["pnpm checks:changed -- --run --keep-going '--also=pnpm knip' '--also=pnpm typecheck' 'a.txt' 'a.txt.note'"], 'explicit paths, so an untracked file never widens or narrows the run');
}));

/** The commands a captured `pnpm checks:changed` line would run, with a runner that starts none. */
function stepsOf(line) {
  const words = execFileSync('sh', ['-c', `printf '%s\\0' ${line.slice('pnpm checks:changed '.length)}`], { encoding: 'utf8' }).split('\0').slice(0, -1);
  const ran = [];
  const status = runSuggestFocusedChecks({
    argv: words,
    stdout: { write() {} },
    spawn: (command) => { ran.push(command); return { status: 0, stdout: '' }; },
    siteDataRefusal: () => null,
  });
  assert.equal(status, 0);
  return ran;
}

test('add runs none of the slow steps and pr runs every one of them once', () => fixture(({ root, at, commitIn, sh, slice }) => {
  const deleted = 'scripts/desktop/desktop-doctor.mjs';
  const rust = 'src-tauri/crates/mcp-server/src/main.rs';
  mkdirSync(join(root, dirname(deleted)), { recursive: true });
  commitIn(root, deleted, 'old\n', 'a file the slice deletes');
  sh('push', '-q', 'origin', 'main');
  const { path } = start(makeGit(root), 'topic', { now: NOW, exec: idle });
  const { dir } = slice('feat/a', 'package.json', '{}\n');
  // The program is weighed only for what can bring it a dependency, not for a source file.
  const build = 'src-tauri/crates/mcp-server/build.rs';
  for (const file of [rust, build, 'tests/e2e/app-shell/title-band-moves-window.spec.ts']) {
    mkdirSync(join(dir, dirname(file)), { recursive: true });
    commitIn(dir, file, '\n', file);
  }
  at(dir)('rm', '-q', deleted);
  at(dir)('commit', '-q', '-m', 'delete it');
  const lines = [];
  let installs = 0;
  const exec = (command) => {
    if (command === WORKTREE_SETUP[0]) return (installs += 1, 0);
    lines.push(command);
    return lines.length > 1 ? 1 : 0;
  };
  runIntegration(['add', 'feat/a'], { cwd: path, io: { log() {} }, exec });
  runIntegration(['pr', '--title=chore: topic'], { cwd: path, io: { log() {} }, exec });
  assert.equal(installs, 1, 'the slice changed package.json, so add installs once before its checks');
  assert.equal(lines.length, 2);
  const [added, opened] = lines.map(stepsOf);
  const slow = {
    'browser specs': /playwright test .*title-band-moves-window/,
    'the Windows Rust lint': /^pnpm rust:lint:windows$/,
    'the MCP comparison': /^pnpm test:mcp:differential && pnpm mcp:differential$/,
    'the release MCP build and its size': /^pnpm mcp:program-size:check$/,
    'desktop readiness, which only the deleted file selects': /^pnpm test:desktop:check$/,
    knip: /^pnpm knip$/,
  };
  for (const [name, pattern] of Object.entries(slow)) {
    assert.deepEqual(added.filter((command) => pattern.test(command)), [], `integration:add and a slice leave ${name} out`);
    assert.equal(opened.filter((command) => pattern.test(command)).length, 1, `integration:pr runs ${name} once`);
  }
  assert.ok(added.some((command) => command.includes('cargo clippy')), 'a slice still lints its crates');
  for (const ran of [added, opened]) assert.equal(ran.filter((command) => command === 'pnpm test:contracts').length, 1, 'every contract runs on the slice and on the integration tree');
  // A batched `node --test` writes its report to a temporary file of its own, so compare without it.
  const same = (command) => command.replace(/ --test-reporter-destination=\S+/g, '');
  const missing = added.filter((command) => !opened.map(same).includes(same(command)) && !/^pnpm exec (?:vitest|node --test)/.test(command));
  assert.deepEqual(missing, [], 'integration:pr runs whatever add ran');
}));

test('add stops on a conflict with the files listed and the merge left for the lead', () => fixture(({ root, at, slice }) => {
  const { path } = start(makeGit(root), 'topic', { now: NOW, exec: idle });
  slice('feat/a', 'shared.txt', 'A\ntwo\nthree\n');
  slice('feat/b', 'shared.txt', 'B\ntwo\nthree\n');
  assert.equal(add(makeGit(path), 'feat/a').state, 'merged');
  const result = add(makeGit(path), 'feat/b');
  assert.equal(result.state, 'conflict');
  assert.deepEqual(result.conflicts, ['shared.txt']);
  assert.match(at(path)('status', '--porcelain'), /^UU shared\.txt/m);

  writeFileSync(join(path, 'shared.txt'), 'AB\ntwo\nthree\n');
  at(path)('add', 'shared.txt');
  at(path)('commit', '-q', '--no-edit');
  assert.equal(add(makeGit(path), 'feat/b').state, 'merged', 'after the lead commits the resolution, add continues');
}));

test('add refuses outside an integration branch', () => fixture(({ root, slice }) => {
  slice('feat/a', 'a.txt', 'a\n');
  assert.throws(() => add(makeGit(root), 'feat/a'), /run this in the integration worktree/);
}));

test('the pull request body lists each component at its head and every conflicted file', () => fixture(({ root, at, slice }) => {
  const { path } = start(makeGit(root), 'topic', { now: NOW, exec: idle });
  const a = slice('feat/a', 'shared.txt', 'A\ntwo\nthree\n');
  const b = slice('feat/b', 'shared.txt', 'B\ntwo\nthree\n');
  add(makeGit(path), 'feat/a');
  add(makeGit(path), 'feat/b');
  writeFileSync(join(path, 'shared.txt'), 'AB\ntwo\nthree\n');
  at(path)('add', 'shared.txt');
  at(path)('commit', '-q', '--no-edit');

  const items = components(makeGit(path), 'HEAD', 'origin/main');
  assert.deepEqual(items.map((item) => [item.branch, item.head]), [['feat/a', a.head], ['feat/b', b.head]]);
  const body = prBody({ items, lanes: ['pnpm typecheck'] });
  assert.match(body, new RegExp(`- \`feat/a\` @ ${a.head.slice(0, 9)}, merged with \`--no-ff\``));
  assert.match(body, /### Conflicts\n\n- `shared\.txt`: conflicted when `feat\/b` merged/);
  assert.match(body, /## Test plan\n\n- `pnpm typecheck` passed on the integration tree/);
}));

test('prune refuses until main holds the integration head, then removes it with every merged component and keeps a moved one', () => fixture(({ root, sh, at, commitIn, slice }) => {
  const { branch, path } = start(makeGit(root), 'topic', { now: NOW, exec: idle });
  const a = slice('feat/a', 'a.txt', 'a\n');
  const b = slice('feat/b', 'b.txt', 'b\n');
  add(makeGit(path), 'feat/a');
  add(makeGit(path), 'feat/b');
  at(path)('push', '-q', 'origin', 'HEAD');

  assert.match(prunePlanFor(makeGit(root), branch).refused, /not provably landed.*pnpm pr:land/);

  sh('merge', '-q', '--no-ff', '-m', `Merge ${branch} (#1)`, branch);
  sh('push', '-q', 'origin', 'main');
  commitIn(b.dir, 'late.txt', 'late\n', 'feat/b: after the merge');

  const { actions } = prunePlanFor(makeGit(root), branch);
  const byBranch = Object.fromEntries(actions.map((action) => [action.branch, action]));
  assert.deepEqual(Object.keys(byBranch).sort(), ['feat/a', 'feat/b', branch].sort());
  assert.equal(byBranch[branch].keep, undefined);
  assert.equal(byBranch[branch].worktree, path);
  assert.equal(byBranch['feat/a'].keep, undefined);
  assert.equal(byBranch['feat/a'].head, a.head);
  assert.match(byBranch['feat/b'].keep, /not provably landed/, 'a slice that moved after the merge is reported, not deleted');

  const log = [];
  const pulls = { openFor: () => null, close() { throw new Error('no pull request is open'); } };
  assert.equal(runIntegration(['prune', branch, '--apply'], { cwd: root, io: { log: (line) => log.push(line) }, pulls }), 1);
  assert.ok(!existsSync(path), 'the integration worktree is gone');
  assert.ok(!existsSync(a.dir), 'the merged slice worktree is gone');
  assert.ok(existsSync(b.dir), 'the moved slice keeps its worktree');
  assert.equal(sh('branch', '--list', branch, 'feat/a'), '');
  assert.equal(sh('ls-remote', '--heads', 'origin', branch), '');
  assert.match(log.join('\n'), /1 branch\(es\) kept/);
  assert.match(sh('log', '--format=%s', 'main'), /feat\/a: one\nfeat\/a: two|feat\/a: two\n.*feat\/a: one/s, 'every slice commit stays in main');
}));

test('a merge that changes the lockfile or a manifest installs before its checks, any other merge does not', () => {
  assert.equal(installAfterMerge(['pnpm-lock.yaml', 'src/a.ts']), 'pnpm install --frozen-lockfile --offline');
  assert.equal(installAfterMerge(['package.json']), 'pnpm install --frozen-lockfile --offline');
  assert.equal(installAfterMerge(['pnpm-workspace.yaml']), 'pnpm install --frozen-lockfile --offline');
  assert.equal(installAfterMerge(['src/a.ts', 'mcp/package.json.md', 'docs/package.json']), null);
});

test('add refuses a slice past the limit, says what to do, and joins one whose reason the pull request then shows', () => fixture(({ root, at, slice }) => {
  const { path } = start(makeGit(root), 'topic', { now: NOW, exec: idle });
  const names = Array.from({ length: MAX_SLICES + 1 }, (_, index) => `feat/s${index}`);
  for (const [index, name] of names.entries()) slice(name, `${index}.txt`, 'x\n');
  for (const name of names.slice(0, MAX_SLICES)) assert.equal(add(makeGit(path), name).state, 'merged');
  assert.equal(add(makeGit(path), names[0]).state, 'merged', 'a slice already in a full branch is still checked again');
  const before = at(path)('rev-parse', 'HEAD');
  const said = [];
  const io = { log: (line) => said.push(line) };
  const last = names.at(-1);
  assert.equal(runIntegration(['add', last], { cwd: path, io, exec: idle }), 1);
  assert.match(said.join('\n'), new RegExp(`holds ${MAX_SLICES} slices.*land ${last} by itself`));
  assert.equal(at(path)('rev-parse', 'HEAD'), before, 'nothing was merged');
  assert.equal(runIntegration(['add', last, '--over=  '], { cwd: path, io, exec: idle }), 1, 'an empty reason is none');
  assert.equal(runIntegration(['add', last, '--over=both sides of one file format'], { cwd: path, io, exec: idle }), 0);
  const body = prBody({ items: components(makeGit(path), 'HEAD', 'origin/main'), lanes: [] });
  assert.equal(body.match(/past the slice limit: both sides of one file format/g)?.length, 1);
}));

test('the merge of origin/main takes no slice place', () => fixture(({ root, sh, commitIn, slice }) => {
  const { path } = start(makeGit(root), 'topic', { now: NOW, exec: idle });
  for (let index = 0; index < MAX_SLICES; index += 1) {
    slice(`feat/s${index}`, `${index}.txt`, 'x\n');
    if (index === 1) {
      commitIn(root, 'main.txt', 'm\n', 'main moves');
      sh('push', '-q', 'origin', 'main');
      makeGit(path).out('merge', '-q', '--no-ff', '--no-edit', 'origin/main');
    }
    assert.equal(add(makeGit(path), `feat/s${index}`).state, 'merged');
  }
}));
