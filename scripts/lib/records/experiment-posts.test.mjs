import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { appendOnlyProblem, isExperimentPost, postHistoryProblems, readExperimentPosts } from './experiment-posts.mjs';
import { listExperiments } from '../../records/list-experiments.mjs';

const GATE = fileURLToPath(new URL('../../records/check-decision-record.mjs', import.meta.url));

const post = (id, { metrics = 'metrics:\n  faults_planted: 4\n  faults_caught: 0', body = 'Body.' } = {}) =>
  `---\ntitle: Probe ${id}\ndoc_type: experiment\nstatus: historical\narea: formation\nid: ${id}\ndate: ${id.slice(0, 10)}\n`
  + `subjects:\n  - code-reviewer\nmethod: team-vs-single\n${metrics}\nverdict: rejected\nlinks:\n  - PR #1\n---\n\n# Probe\n\n${body}\n`;

function repo(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'atlas-experiments-'));
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  }
  return root;
}

test('a post is a dated file directly in docs/experiments; the README is not', () => {
  assert.equal(isExperimentPost('docs/experiments/2026-12-19-bar.md'), true);
  assert.equal(isExperimentPost('docs/experiments/README.md'), false);
  assert.equal(isExperimentPost('docs/experiments/old/2026-12-19-bar.md'), false);
});

test('only appended dated Follow-up lines that link a post leave a committed post unchanged', () => {
  const base = post('2026-12-19-bar');
  const follow = 'Follow-up (2026-12-20): round 2 measured unplanted defects [newer post](2026-12-20-bar-two.md).';
  assert.equal(appendOnlyProblem(base, `${base}\n${follow}\n`), null);
  assert.match(appendOnlyProblem(base, base.replace('Body.', 'Edited.')), /committed text changed/);
  assert.match(appendOnlyProblem(base, `${base}\nA new paragraph.\n`), /not a dated Follow-up/);
  assert.match(appendOnlyProblem(base, `${base}\n${follow}\n`, { postExists: () => false }), /does not exist/);
  assert.equal(appendOnlyProblem(base.replace(/\n/g, '\r\n'), base), null, 'line endings are not an edit');
});

test('a Follow-up line ends at its link and links a post that sorts after the one it is appended to', () => {
  const self = 'docs/experiments/2026-12-19-bar.md';
  const base = post('2026-12-19-bar');
  const line = (target, tail = '.') => `${base}\nFollow-up (2026-12-20): reran it [newer](${target})${tail}\n`;
  assert.equal(appendOnlyProblem(base, line('2026-12-20-bar-two.md'), { self }), null);
  assert.equal(appendOnlyProblem(base, line('2026-12-20-bar-two.md', ''), { self }), null);
  assert.match(appendOnlyProblem(base, line('2026-12-20-bar-two.md', ', and the old verdict was wrong after all.'), { self }), /not a dated Follow-up/);
  assert.match(appendOnlyProblem(base, line('2026-12-18-older.md'), { self }), /not newer than the post itself/);
  assert.match(appendOnlyProblem(base, line('2026-12-19-bar.md'), { self }), /not newer than the post itself/);
});

test('any change to a committed post other than an append is refused, whatever its git status', () => {
  const file = 'docs/experiments/2026-12-19-bar.md';
  const text = post('2026-12-19-bar');
  const read = () => text;
  const check = (status) => postHistoryProblems([{ status, path: file }], { readBase: read, readHead: read, postExists: () => true });
  assert.deepEqual(check('A'), []);
  assert.deepEqual(check('M'), []);
  assert.match(check('T').join(), /changed its file type or state \(git status T\)/);
  assert.match(check('X').join(), /git status X/);
  assert.match(check('D').join(), /deleted or renamed/);
});

test('experiments:list returns each post\'s metrics and names a broken schema', () => {
  const root = repo({
    'docs/experiments/README.md': '# index\n',
    'docs/experiments/2026-12-19-bar.md': post('2026-12-19-bar'),
    'docs/experiments/2026-12-19-broken.md': post('2026-12-19-broken', { metrics: 'metrics:\n  cost_usd: about 35' }),
  });
  try {
    const { posts, broken } = listExperiments(root);
    assert.deepEqual(posts.map((entry) => entry.id), ['2026-12-19-bar', '2026-12-19-broken']);
    assert.deepEqual(posts[0].metrics, { faults_planted: 4, faults_caught: 0 });
    assert.equal(posts[0].verdict, 'rejected');
    assert.deepEqual(posts[0].problems, []);
    assert.deepEqual(broken.map((entry) => entry.id), ['2026-12-19-broken']);
    assert.match(broken[0].problems.join(), /cost_usd is not a number/);
    assert.deepEqual(readExperimentPosts(path.join(root, 'missing')), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('decisions:check refuses a deleted, renamed or rewritten post and accepts a new post or a follow-up', () => {
  const ledger = `# Decisions\n`;
  const root = repo({ 'docs/DECISIONS.md': ledger, 'docs/experiments/2026-12-19-bar.md': post('2026-12-19-bar') });
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  const commit = (message) => {
    git('add', '.');
    git('-c', 'user.email=t@example.com', '-c', 'user.name=Probe', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', message);
  };
  const gate = () => spawnSync(process.execPath, [GATE, '--base=base'], { cwd: root, encoding: 'utf8' });
  const restore = () => git('reset', '-q', '--hard', 'base');
  try {
    git('init', '-q');
    commit('base');
    git('tag', 'base');

    writeFileSync(path.join(root, 'docs/experiments/2026-12-20-bar-two.md'), post('2026-12-20-bar-two'));
    writeFileSync(path.join(root, 'docs/experiments/2026-12-19-bar.md'), `${post('2026-12-19-bar')}\nFollow-up (2026-12-20): superseded [round two](2026-12-20-bar-two.md).\n`);
    commit('new post and follow-up');
    assert.equal(gate().status, 0, gate().stderr);
    restore();

    rmSync(path.join(root, 'docs/experiments/2026-12-19-bar.md'));
    commit('delete');
    let result = gate();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /2026-12-19-bar\.md: a committed experiment post was deleted or renamed/);
    restore();

    git('mv', 'docs/experiments/2026-12-19-bar.md', 'docs/experiments/2026-12-19-renamed.md');
    commit('rename');
    assert.match(gate().stderr, /deleted or renamed/);
    restore();

    writeFileSync(path.join(root, 'docs/experiments/2026-12-19-bar.md'), post('2026-12-19-bar', { body: 'A better story.' }));
    commit('rewrite');
    result = gate();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /committed text changed/);
    restore();

    rmSync(path.join(root, 'docs/experiments/2026-12-19-bar.md'));
    symlinkSync('../DECISIONS.md', path.join(root, 'docs/experiments/2026-12-19-bar.md'));
    commit('symlink');
    result = gate();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /changed its file type or state \(git status T\)/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
