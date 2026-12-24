import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { giveOwnGitHome } from '../lib/test-git/own-git-config.mjs';
import { runResolve } from './conflicts-resolve.mjs';

giveOwnGitHome();
const env = { ...process.env };
const lines = (...list) => `${list.join('\n')}\n`;

/** A repository on `feat/ours`, with `main` beside it: `base`, `ours` and `theirs` are file maps; null deletes. */
function repository(t, { base, ours = {}, theirs = {} }) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'atlas-resolve-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const write = (file, body) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), body);
  };
  const commit = (files, subject) => {
    for (const [file, body] of Object.entries(files)) {
      if (body === null) rmSync(join(root, file));
      else write(file, body);
    }
    git('add', '--all');
    git('commit', '-q', '-m', subject);
  };
  git('init', '-q', '-b', 'main');
  commit(base, 'base');
  git('checkout', '-q', '-b', 'feat/ours');
  if (Object.keys(ours).length > 0) commit(ours, 'feat: ours says why');
  git('checkout', '-q', 'main');
  if (Object.keys(theirs).length > 0) commit(theirs, 'fix: theirs says why');
  git('checkout', '-q', 'feat/ours');
  const run = (args = [], { tool = '/nonexistent/mergiraf' } = {}) => {
    const said = [];
    const io = { log: (text) => said.push(text), error: (text) => said.push(text) };
    const status = runResolve(args.includes('--check') ? args : ['--onto=main', ...args], { io, cwd: root, env: { ...env, ATLAS_MERGIRAF: tool } });
    return { status, said: said.join('\n') };
  };
  return {
    root, git, write, commit, run,
    read: (file) => readFileSync(join(root, file), 'utf8'),
    packet: () => readFileSync(join(root, '.git', 'conflicts-packet.md'), 'utf8'),
    merging: () => existsSync(join(root, '.git', 'MERGE_HEAD')),
  };
}

/** A stand-in for mergiraf that answers every file with `body`. */
function fakeTool(t, body) {
  const folder = mkdtempSync(join(tmpdir(), 'atlas-fake-tool-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const tool = join(folder, 'mergiraf');
  writeFileSync(tool, `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[0] === 'merge') require('node:fs').writeFileSync(args[args.indexOf('-o') + 1], ${JSON.stringify(body)});
`);
  chmodSync(tool, 0o755);
  return tool;
}

const names = (...list) => lines('export const names = [', ...list.map((name) => `  '${name}',`), '];');
const oneList = { base: { 'names.mjs': names('area') }, ours: { 'names.mjs': names('area', 'seat') }, theirs: { 'names.mjs': names('area', 'team') } };

test('a dirty tree is refused with its files named, and nothing is merged', (t) => {
  const { write, run, merging } = repository(t, oneList);
  write('names.mjs', names('area', 'draft'));
  const { status, said } = run();
  assert.equal(status, 2);
  assert.match(said, /uncommitted changes.*names\.mjs/);
  assert.equal(merging(), false);
});

test('a tool answer that keeps both sides is staged, never committed', (t) => {
  const { git, read, run, merging } = repository(t, oneList);
  const head = git('rev-parse', 'HEAD');
  const { status, said } = run([], { tool: fakeTool(t, names('area', 'seat', 'team')) });
  assert.equal(status, 0);
  assert.match(said, /settled {2}names\.mjs \(mergiraf\)/);
  assert.match(said, /pnpm checks:changed/);
  assert.equal(read('names.mjs'), names('area', 'seat', 'team'));
  assert.equal(git('diff', '--name-only', '--diff-filter=U'), '');
  assert.deepEqual([git('rev-parse', 'HEAD'), merging()], [head, true]);
});

test('a tool answer that drops a line, or holds a marker, leaves the original conflict', (t) => {
  for (const body of [names('area', 'team'), `${names('area', 'seat', 'team')}<<<<<<< LEFT\n`]) {
    const { read, run, git } = repository(t, oneList);
    const { status, said } = run([], { tool: fakeTool(t, body) });
    assert.equal(status, 1);
    assert.match(said, /left {5}names\.mjs: 1 hunk; the mergiraf answer dropped a line/);
    assert.match(read('names.mjs'), /^<{7} [\s\S]*^\|{7} [\s\S]*^={7}$/m);
    assert.equal(git('diff', '--name-only', '--diff-filter=U'), 'names.mjs');
  }
});

test('without the tool the packet holds both sides, the base line each changed, and why', (t) => {
  const long = (word) => `const words = '${'same words here '.repeat(20)}${word}${' and the same after'.repeat(20)}';`;
  const { run, packet, root } = repository(t, {
    base: { 'a.mjs': lines('one();', 'limit(1);', long('old')) },
    ours: { 'a.mjs': lines('one();', 'limit(2);', long('mine')) },
    theirs: { 'a.mjs': lines('one();', 'limit(3);', long('yours')) },
  });
  const { status, said } = run();
  assert.equal(status, 1);
  assert.match(said, /mergiraf is not installed.*brew install mergiraf/);
  assert.ok(said.includes(join(root, '.git', 'conflicts-packet.md')));
  const body = packet();
  assert.match(body, /### line 2\nours: [0-9a-f]{9} feat: ours says why\n- limit\(1\);\n- .*old.*\n\+ limit\(2\);\n\+ .*mine.*\ntheirs: [0-9a-f]{9} fix: theirs says why\n/);
  assert.ok(body.split('\n').every((line) => line.length < 260), 'a long line is cut to what differs');
  assert.doesNotMatch(body, /one\(\)/);
});

test('a dry run says the same and leaves the branch, the index and the files alone', (t) => {
  const { run, git, merging, packet } = repository(t, oneList);
  const { status, said } = run(['--dry-run']);
  assert.equal(status, 1);
  assert.match(said, /trial merge of main .* 1 file in conflict, 0 settled, 1 left/);
  assert.match(packet(), /'seat'[\s\S]*'team'/);
  assert.deepEqual([git('status', '--porcelain'), merging()], ['', false]);
});

test('a deleted file names the commit that deleted it and where its lines went', (t) => {
  const body = (extra = []) => lines(...Array.from({ length: 12 }, (_, at) => `export const step${at} = compute(${at});`), ...extra);
  const part = (from) => lines(...body().split('\n').slice(from, from + 4), ...Array.from({ length: 6 }, (_, at) => `// part ${from}, note ${at}`));
  const { run, packet } = repository(t, {
    base: { 'old.mjs': body() },
    ours: { 'old.mjs': null, 'parts/a.mjs': part(0), 'parts/b.mjs': part(4), 'parts/c.mjs': part(8) },
    theirs: { 'old.mjs': body(['export const added = compute(99);']) },
  });
  const { status, said } = run();
  assert.equal(status, 1);
  assert.match(said, /left {5}old\.mjs: one side deleted it/);
  assert.match(packet(), /Deleted by ours: [0-9a-f]{9} feat: ours says why\nIts lines are now in parts\/a\.mjs \(33%\), parts\/b\.mjs \(33%\), parts\/c\.mjs \(33%\)/);
  assert.match(packet(), /theirs: [0-9a-f]{9} fix: theirs says why\n\+ export const added = compute\(99\);/);
  assert.match(run(['--check']).said, /still in conflict.*old\.mjs/, 'a file nobody kept or removed yet is undecided');
});

test('the check names a lost line with its side and commit, and passes once it is back', (t) => {
  const { run, write, git } = repository(t, oneList);
  run();
  assert.match(run(['--check']).said, /still in conflict.*names\.mjs/);
  write('names.mjs', names('area', 'seat'));
  git('add', 'names.mjs');
  const lost = run(['--check']);
  assert.equal(lost.status, 1);
  assert.match(lost.said, /LOST {2}names\.mjs: 1 line\n {4}theirs [0-9a-f]{9} "fix: theirs says why" line 3: 'team',/);
  write('names.mjs', names('area', 'seat', 'team'));
  const kept = run(['--check']);
  assert.equal(kept.status, 0);
  assert.match(kept.said, /git add before the commit: names\.mjs/);
});

test('a dropped file passes with a reason, which is printed for the commit body', (t) => {
  const { run, write, git } = repository(t, oneList);
  run();
  write('names.mjs', names('area', 'seat'));
  git('add', 'names.mjs');
  assert.equal(run(['--check', '--dropped=names.mjs']).status, 2);
  assert.equal(run(['--check', '--dropped=other.mjs:gone']).status, 2);
  const { status, said } = run(['--check', '--dropped=names.mjs:teams became seats in this branch, so the list no longer names them']);
  assert.equal(status, 0);
  const body = said.split('for the commit body:\n')[1].split('\n[conflicts]')[0];
  assert.match(body.replace(/\n {2}/g, ' '), /^Dropped in names\.mjs: teams became seats .* \(1 line of [0-9a-f]{9}\)$/);
  assert.ok(body.split('\n').every((line) => line.length <= 80));
});

test('the check covers a file Git merged alone, a change one side lost whole, and a staged marker', (t) => {
  const spaced = (first, last) => lines(first, ...Array.from({ length: 9 }, (_, at) => `keep(${at});`), last);
  const { run, write, git } = repository(t, {
    base: { 'both.mjs': spaced('top();', 'end();'), 'single.mjs': lines('start();') },
    ours: { 'both.mjs': spaced('topOfOurs();', 'end();') },
    theirs: { 'both.mjs': spaced('top();', 'endOfTheirs();'), 'single.mjs': lines('start();', 'onlyTheirs();') },
  });
  assert.equal(run().status, 0);
  write('both.mjs', spaced('topOfOurs();', 'end();'));
  assert.match(run(['--check']).said, /LOST {2}both\.mjs[\s\S]*endOfTheirs/);
  write('both.mjs', spaced('topOfOurs();', 'endOfTheirs();'));
  write('single.mjs', lines('start();'));
  assert.match(run(['--check']).said, /LOST {2}single\.mjs[\s\S]*onlyTheirs/);
  write('single.mjs', lines('start();', 'onlyTheirs();'));
  write('both.mjs', `${spaced('topOfOurs();', 'endOfTheirs();')}>>>>>>> main\n`);
  git('add', 'both.mjs');
  assert.match(run(['--check']).said, /still in conflict.*both\.mjs/);
});

test('a line carried into another file, or one the other side had and removed, is no loss', (t) => {
  const { run, write, git, commit } = repository(t, {
    base: { 'a.mjs': lines('one();', 'two();'), 'b.mjs': lines('other();') },
    ours: { 'a.mjs': lines('one();', 'carryMe(now);', 'two();'), 'b.mjs': lines('other();', 'more();') },
    theirs: { 'a.mjs': lines('one();', 'triedFirst(idea);', 'two();') },
  });
  git('checkout', '-q', 'main');
  commit({ 'a.mjs': lines('one();', 'carryMe(now);', 'two();') }, 'fix: theirs tries the line of ours');
  commit({ 'a.mjs': lines('one();', 'settledOn(idea);', 'two();') }, 'fix: theirs takes it back');
  git('checkout', '-q', 'feat/ours');
  run();
  write('a.mjs', lines('one();', 'settledOn(idea);', 'two();'));
  git('add', 'a.mjs');
  assert.equal(run(['--check']).status, 0);
  git('merge', '--abort');
  git('checkout', '-q', '-B', 'feat/ours', 'feat/ours~1');
  commit({ 'a.mjs': lines('one();', 'carryMe(later);', 'two();') }, 'feat: a line only ours has');
  run();
  write('a.mjs', lines('one();', 'settledOn(idea);', 'two();'));
  git('add', 'a.mjs');
  assert.equal(run(['--check']).status, 1);
  write('b.mjs', lines('other();', 'carryMe(later);'));
  assert.equal(run(['--check']).status, 0);
});

const generated = {
  'scripts/i18n/build-messages.mjs': "import { writeFileSync } from 'node:fs';\nwriteFileSync('messages/en.json', 'composed\\n');\n",
  'messages/en.json': 'base\n',
  '.gitignore': 'node_modules\n',
};

test('a generated file comes from its generator, and leaves the index when Git now ignores it', (t) => {
  const sides = { base: generated, ours: { 'messages/en.json': 'ours\n' }, theirs: { 'messages/en.json': 'theirs\n' } };
  const tracked = repository(t, sides);
  const { status, said } = tracked.run();
  assert.equal(status, 0);
  assert.match(said, /settled {2}messages\/en\.json \(build-messages\.mjs\)/);
  assert.equal(tracked.git('show', ':messages/en.json'), 'composed');

  const ignored = repository(t, { ...sides, theirs: { ...sides.theirs, '.gitignore': 'messages/en.json\n' } });
  assert.equal(ignored.run().status, 0);
  assert.deepEqual([ignored.git('ls-files', 'messages'), ignored.read('messages/en.json')], ['', 'composed\n']);
});

test('the page types of an operation are written again by the catalogue, once the rest is settled', (t) => {
  const page = 'src/shared/contract/shelf-facts.ts';
  const writer = "import { writeFileSync } from 'node:fs';\nwriteFileSync('src/shared/contract/shelf-facts.ts', `${process.argv.slice(2)}\\n`);\n";
  const { run, read, git } = repository(t, { base: { [page]: 'base\n', 'scripts/catalogue/check.mjs': writer }, ours: { [page]: 'ours\n' }, theirs: { [page]: 'theirs\n' } });
  assert.equal(run().status, 0);
  assert.equal(read(page), '--write-only\n');
  assert.equal(git('diff', '--name-only', '--diff-filter=U'), '');
});

test('keys two sides added to one JSON file are both kept, and one key set two ways is left', (t) => {
  const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
  const at = 'messages/en/failures.json';
  const settled = (base, ours, theirs) => {
    const { run, read } = repository(t, { base: { [at]: json(base) }, ours: { [at]: json(ours) }, theirs: { [at]: json(theirs) } });
    const { status } = run();
    return status === 0 ? read(at) : null;
  };
  const base = { gone: 'Gone.', late: 'Late.' };
  assert.equal(settled(base, { ...base, 'shelf-lent': 'Lent.' }, { ...base, 'shelf-torn': 'Torn.' }), json({ ...base, 'shelf-torn': 'Torn.', 'shelf-lent': 'Lent.' }));
  assert.equal(settled(base, { late: 'Late.' }, { ...base, late: 'Too late.' }), json({ late: 'Too late.' }));
  assert.equal(settled({ a: { b: 1 } }, { a: { b: 1, c: 2 } }, { a: { b: 1, d: 3 } }), json({ a: { b: 1, d: 3, c: 2 } }));
  assert.equal(settled(base, { ...base, late: 'Slow.' }, { ...base, late: 'Too late.' }), null);
  assert.equal(settled(base, { late: 'Late.' }, { gone: 'It left.', late: 'Late.' }), null);
});

test('a generator waits while a file it may read is in conflict', (t) => {
  const { run, read } = repository(t, {
    base: { ...generated, 'names.mjs': names('area') },
    ours: { 'messages/en.json': 'ours\n', 'names.mjs': names('area', 'seat') },
    theirs: { 'messages/en.json': 'theirs\n', 'names.mjs': names('area', 'team') },
  });
  assert.match(run().said, /waits {4}messages\/en\.json: generated: node scripts\/i18n\/build-messages\.mjs once the rest is settled/);
  assert.match(read('messages/en.json'), /^<{7} /);
});

test('a resolution git rerere recorded is taken only while it keeps both sides', (t) => {
  for (const [recorded, state] of [[names('area', 'seat', 'team'), /settled {2}names\.mjs \(your recorded resolution\)/], [names('area', 'seat'), /left {5}names\.mjs/]]) {
    const { run, git, write, read } = repository(t, oneList);
    git('config', 'rerere.enabled', 'true');
    run();
    write('names.mjs', recorded);
    git('add', 'names.mjs');
    git('commit', '-q', '-m', 'merge main');
    git('reset', '-q', '--hard', 'HEAD~1');
    const { said } = run();
    assert.match(said, state);
    if (/left/.test(state.source)) assert.match(read('names.mjs'), /^<{7} /m);
  }
});

test('a merge already in progress, or one already held, is said and left alone', (t) => {
  const { run, git } = repository(t, oneList);
  run();
  assert.match(run().said, /already in progress/);
  git('merge', '--abort');
  assert.equal(runResolve(['--onto=feat/ours'], { io: { log: () => {}, error: () => {} }, cwd: git('rev-parse', '--show-toplevel') }), 0);
  assert.equal(run(['--check']).status, 2);
});

test('inside a Git hook the command still answers for its own folder', (t) => {
  const { run, root } = repository(t, oneList);
  const other = repository(t, oneList);
  process.env.GIT_DIR = join(other.root, '.git');
  t.after(() => { delete process.env.GIT_DIR; });
  run();
  assert.equal(existsSync(join(root, '.git', 'MERGE_HEAD')), true);
  assert.equal(other.merging(), false);
});
