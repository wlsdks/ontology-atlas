import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import '../lib/test-git/own-git-config.mjs';
import { QUOTE_MAX_WORDS, changedPosts, publishFindings } from './publish-check.mjs';

const SCRIPT = fileURLToPath(new URL('./publish-check.mjs', import.meta.url));

const post = (body, { limits = true } = {}) =>
  `---\ntitle: Probe\ndoc_type: experiment\nstatus: historical\n---\n\n# Probe\n\n## Question\n\n${body}\n\n`
  + `${limits ? '## What this does not show\n\nOne run.\n\n' : ''}## Sources\n\n- PR #1\n`;

const kinds = (text) => publishFindings(text).map(({ kind }) => kind);

// Fake values with the real shapes, assembled so this file holds no token-shaped literal.
const PLANTED = [
  ['secret', `The key was ${'gh' + 'p_'}${'a1'.repeat(18)} in the log.`],
  ['secret', `-----BEGIN ${'PRIVATE'} KEY-----`],
  ['secret', `Header: Bearer ${'abc123XYZ'.repeat(3)}`],
  ['secret', `Cloned from https://someone:${'hunter2'}@code.example.net/repo.`],
  ['secret', `api_key = "${'Zx9'.repeat(7)}"`],
  ['secret', `a token ${['eyJhbGciOiJIUzI1', 'eyJzdWIiOiIxMjM0', 'c2lnbmF0dXJlLXg'].join('.')}`],
  ['personal data', 'It ran in /Users/alice/dev/repo.'],
  ['personal data', 'Logs went to /home/bob/run.log.'],
  ['personal data', 'Mail ops-lead@company.io for access.'],
  ['personal data', 'Thanks to @octo-person for the review.'],
  ['personal data', 'The runner was build-07.internal.'],
  ['personal data', 'It answered on 10.1.4.22 at first.'],
  ['blockquote', '> A paragraph taken from somewhere else.'],
  ['quotation', 'The page said "measure twice and cut once, then measure again" about it.'],
  ['quotation', 'They called it “a fast path that skips every check we wrote”.'],
  ['external image', '![chart](https://images.example.org/chart.png)'],
  ['external image', '<img src="//cdn.example.org/x.png" alt="">'],
  ['trademark notice', 'The app is built on the Tauri framework.'],
  ['trademark notice', 'We bisected it with Git.'],
];

test('each planted violation is found, with the line it stands on', () => {
  for (const [kind, line] of PLANTED) {
    const text = post(`Clean opening sentence.\n\n${line}`);
    const findings = publishFindings(text);
    assert.deepEqual(findings.map((finding) => finding.kind), [kind], `${kind}: ${line}`);
    assert.equal(text.split('\n')[findings[0].line - 1], line, `${kind} names its line`);
  }
});

test('a post without its limits section is refused at the Sources heading', () => {
  const text = post('One sentence.', { limits: false });
  const [finding] = publishFindings(text);
  assert.equal(finding.kind, 'limits');
  assert.equal(text.split('\n')[finding.line - 1], '## Sources');
});

test('a secret is masked in the finding, never printed whole', () => {
  const token = `${'gh' + 'p_'}${'b2'.repeat(18)}`;
  const [finding] = publishFindings(post(`It was ${token}.`));
  assert.doesNotMatch(finding.message, new RegExp(token));
});

test('a quotation is measured across a wrapped line and reported on its first line', () => {
  const text = post('The reader said "this tab lists\nthe questions a person must answer" at once.');
  const [finding] = publishFindings(text);
  assert.equal(finding.kind, 'quotation');
  assert.match(text.split('\n')[finding.line - 1], /The reader said/);
});

test('what a clean post may hold passes: labels, our own code, placeholders and reserved names', () => {
  const clean = [
    `A short label such as "Ask before every write" stays (${QUOTE_MAX_WORDS} words at most).`,
    'Package scopes in code (`@types/node`) and paths like `~/dev/repo` or /Users/<name>/ are fine.',
    'Example mail goes to someone@example.com; the dev server answered on 127.0.0.1:3000.',
    '`.claude/settings.local.json` is a file, not a host.',
    'Commit 617c545db7 and tokens_k: 120 are numbers, not secrets.',
    '![our chart](2026-12-20-chart.png)',
    'It ran on the Node.js® runtime, with `git bisect` and GitHub Actions.',
    '```text\n> a log line inside code is not a blockquote\n"a quoted string inside a code block of many words"\n```',
  ].join('\n\n');
  assert.deepEqual(kinds(post(clean)), ['trademark notice'], 'Node.js named without its notice');
  assert.deepEqual(kinds(`${post(clean)}\nNode.js® is a trademark of its respective owner.\n`), []);
});

test('secrets and personal data are found inside code blocks and frontmatter too', () => {
  const text = post('```sh\ncd /Users/alice/dev\n```').replace('title: Probe', 'title: Probe by @someone');
  assert.deepEqual(kinds(text), ['personal data', 'personal data']);
});

function repo() {
  const root = mkdtempSync(path.join(tmpdir(), 'atlas-publish-check-'));
  const run = (...args) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });
  run('init', '-q', '-b', 'main');
  run('config', 'user.email', 'probe@example.com');
  run('config', 'user.name', 'probe');
  mkdirSync(path.join(root, 'docs/experiments'), { recursive: true });
  writeFileSync(path.join(root, 'docs/experiments/2026-12-01-old.md'), post('Old.'));
  writeFileSync(path.join(root, 'docs/experiments/README.md'), '# Index\n');
  run('add', '.');
  run('commit', '-q', '-m', 'base');
  run('checkout', '-q', '-b', 'feature');
  writeFileSync(path.join(root, 'docs/experiments/2026-12-02-committed.md'), post('Committed.'));
  run('add', '.');
  run('commit', '-q', '-m', 'post');
  writeFileSync(path.join(root, 'docs/experiments/2026-12-03-untracked.md'), post('Untracked.'));
  writeFileSync(path.join(root, 'docs/experiments/README.md'), '# Index, edited\n');
  return root;
}

test('by default it checks the posts this branch added, committed or not, and no other file', () => {
  const root = repo();
  try {
    assert.deepEqual(changedPosts(root, 'main'), [
      { post: 'docs/experiments/2026-12-02-committed.md', addedLines: null },
      { post: 'docs/experiments/2026-12-03-untracked.md', addedLines: null },
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the command fails on a finding with file and line, passes a clean post, and refuses to check nothing', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'atlas-publish-posts-'));
  try {
    const bad = path.join(dir, 'bad.md');
    const good = path.join(dir, 'good.md');
    writeFileSync(bad, post('Ran in /Users/alice/dev.'));
    writeFileSync(good, post('Ran in a temporary folder.'));
    const red = spawnSync(process.execPath, [SCRIPT, bad], { encoding: 'utf8' });
    assert.equal(red.status, 1);
    assert.match(red.stderr, /bad\.md:11: personal data: home-directory path \/Users\/alice/);
    const green = spawnSync(process.execPath, [SCRIPT, good], { encoding: 'utf8' });
    assert.equal(green.status, 0, green.stderr);
    assert.match(green.stdout, /ok · 1 post/);
    const root = repo();
    try {
      execFileSync('git', ['add', '.'], { cwd: root });
      execFileSync('git', ['commit', '-q', '-m', 'all'], { cwd: root });
      execFileSync('git', ['checkout', '-q', 'main'], { cwd: root });
      execFileSync('git', ['checkout', '-q', '-b', 'empty'], { cwd: root });
      const idle = spawnSync(process.execPath, [SCRIPT, '--base=main'], { cwd: root, encoding: 'utf8' });
      assert.equal(changedPosts(root, 'main').length, 0);
      assert.ok(idle.status !== 0, 'checking zero posts is not a pass');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const OLD_QUOTE = 'The page said "measure twice and cut once, then measure again" about it.';
const FOLLOW_UP = 'Follow-up (2026-12-21): a rerun held the result, [the rerun](2026-12-21-rerun.md).';

/** A base with a published post whose old text breaks a rule, and a branch that appends to it. */
function repoWithPublishedPost() {
  const root = mkdtempSync(path.join(tmpdir(), 'atlas-publish-followup-'));
  const run = (...args) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });
  run('init', '-q', '-b', 'main');
  run('config', 'user.email', 'probe@example.com');
  run('config', 'user.name', 'probe');
  mkdirSync(path.join(root, 'docs/experiments'), { recursive: true });
  writeFileSync(path.join(root, 'docs/experiments/2026-12-01-old.md'), post(OLD_QUOTE));
  run('add', '.');
  run('commit', '-q', '-m', 'base');
  run('checkout', '-q', '-b', 'feature');
  return { root, run, file: path.join(root, 'docs/experiments/2026-12-01-old.md') };
}

const check = (root) => spawnSync(process.execPath, [SCRIPT, '--base=main'], { cwd: root, encoding: 'utf8' });

test('a changed post is checked on its added lines only, so a clean Follow-up passes over old text', () => {
  const { root, run, file } = repoWithPublishedPost();
  try {
    appendFileSync(file, `\n${FOLLOW_UP}\n`);
    run('commit', '-q', '-am', 'follow-up');
    assert.deepEqual(changedPosts(root, 'main'), [{ post: 'docs/experiments/2026-12-01-old.md', addedLines: new Set([20, 21]) }]);
    const green = check(root);
    assert.equal(green.status, 0, green.stderr);
    const named = spawnSync(process.execPath, [SCRIPT, 'docs/experiments/2026-12-01-old.md'], { cwd: root, encoding: 'utf8' });
    assert.match(named.stderr, /2026-12-01-old\.md:11: quotation/, 'a post named on the command line is checked whole');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('an added line of a changed post, committed or not, is reported with its line', () => {
  const { root, run, file } = repoWithPublishedPost();
  try {
    appendFileSync(file, `\n${FOLLOW_UP} Run in /Users/alice/dev.\n`);
    run('commit', '-q', '-am', 'follow-up');
    appendFileSync(file, `${OLD_QUOTE}\n`);
    const red = check(root);
    assert.equal(red.status, 1);
    const findings = red.stderr.split('\n').filter((line) => line.startsWith('docs/'));
    assert.deepEqual(findings.map((line) => line.split(': ')[0] + ': ' + line.split(': ')[1]), [
      'docs/experiments/2026-12-01-old.md:21: personal data',
      'docs/experiments/2026-12-01-old.md:22: quotation',
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a post the branch adds is still checked whole, its limits section included', () => {
  const { root, run } = repoWithPublishedPost();
  try {
    writeFileSync(path.join(root, 'docs/experiments/2026-12-02-new.md'), post(OLD_QUOTE, { limits: false }));
    run('add', '.');
    run('commit', '-q', '-m', 'new post');
    const red = check(root);
    assert.equal(red.status, 1);
    assert.match(red.stderr, /2026-12-02-new\.md:11: quotation/);
    assert.match(red.stderr, /2026-12-02-new\.md:\d+: limits/);
    assert.doesNotMatch(red.stderr, /2026-12-01-old\.md/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
