/**
 * The case table the app's engine (`src-tauri/crates/worktree-conflicts/tests/shared_cases.rs`) runs
 * too, through `planMerge` with no merge tool: a rule both keep changes by changing a case.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { createGit } from './git.mjs';
import { planMerge } from './settle.mjs';

const { cases } = JSON.parse(readFileSync(new URL('../../../../tests/fixtures/worktree-conflict-cases.json', import.meta.url), 'utf8'));
const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))),
  GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
};

/** The case's commits, on branches `main`, `a` and `b`. */
function build(t, { base, a, b, steps }) {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'atlas-shared-case-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const commit = (files, subject) => {
    for (const [file, text] of Object.entries(files)) {
      const at = path.join(root, file);
      if (text === null) rmSync(at);
      else {
        mkdirSync(path.dirname(at), { recursive: true });
        writeFileSync(at, text);
      }
    }
    git('add', '--all');
    git('commit', '-q', '-m', subject);
  };
  git('init', '-q', '-b', 'main');
  for (const [key, value] of [['user.name', 'Fixture'], ['user.email', 'fixture@example.invalid'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false'], ['core.excludesFile', 'ignores-nothing']]) git('config', key, value);
  commit(base, 'base');
  git('branch', 'a');
  git('branch', 'b');
  for (const { on, files, merge, tag } of steps ?? [{ on: 'a', files: a }, { on: 'b', files: b }]) {
    git('checkout', '-q', on);
    if (merge && files) {
      // The merge stops, and the files are how the branch settled it.
      spawnSync('git', ['merge', '-q', '--no-commit', merge], { cwd: root, env });
      commit(files, `${on} settles ${merge}`);
    } else if (merge) git('merge', '-q', '--no-ff', '-m', `merge ${merge}`, merge);
    else commit(files, `${on} changes files`);
    if (tag) git('tag', tag);
  }
  git('checkout', '-q', 'main');
  return createGit(root);
}

/** Git lists a file that meets a folder of its name as `<name>~<branch>`. */
const nameOf = (file, branches) => branches.reduce((name, branch) => (name.endsWith(`~${branch}`) ? name.slice(0, -branch.length - 1) : name), file);

/** Merge bases that collide leave Git's own markers where the text before both would be. */
const withoutOwnMarkers = (place) => (place.before.some((line) => /^<+ Temporary merge branch 1/.test(line)) ? { ...place, before: [] } : place);

/** The places between Git's `zdiff3` markers, each side's lines and the ones before both. */
function places(marked) {
  const found = [];
  let part = null;
  for (const line of marked.split('\n')) {
    if (line.startsWith('<<<<<<< ')) {
      found.push({ a: [], before: [], b: [] });
      part = 'a';
    } else if (part === 'a' && line.startsWith('||||||| ')) part = 'before';
    else if (part === 'before' && line === '=======') part = 'b';
    else if (part === 'b' && line.startsWith('>>>>>>> ')) part = null;
    else if (part) found.at(-1)[part].push(line);
  }
  return found;
}

function kindOf({ stages, marked }) {
  if (stages[1] && stages[3] && !stages[2]) return 'deletedByA';
  if (stages[1] && stages[2] && !stages[3]) return 'deletedByB';
  if (!stages[2] || !stages[3]) return 'otherName';
  return marked === null ? 'binary' : 'text';
}

for (const shared of cases) {
  test(shared.name, (t) => {
    const git = build(t, shared);
    const [ours, theirs] = shared.compare ?? ['a', 'b'];
    const { files } = planMerge(git, { ours, theirs, tool: null });
    assert.equal(files.length > 0, shared.collides);
    const stoppedOn = files.filter(({ stages }) => stages[2] || stages[3]);
    const rows = stoppedOn.map((row) => {
      const kind = kindOf(row);
      return { path: nameOf(row.file, [ours, theirs]), kind, hunks: kind === 'text' ? places(row.marked).map(withoutOwnMarkers) : [] };
    });
    const expected = shared.files.map(({ path: file, kind, hunks }) => ({ path: file, kind, hunks: hunks.map(({ a, b, before }) => ({ a, before, b })) }));
    assert.deepEqual(rows, expected);
    for (const [index, { hunks }] of shared.files.entries()) {
      if (hunks.length === 0) continue;
      const { stages } = stoppedOn[index];
      const [mine, other] = git.blobs([stages[2], stages[3]]).map((text) => text.split('\n'));
      for (const { lineA, lineB, a, b } of hunks) {
        assert.deepEqual(mine.slice(lineA - 1, lineA - 1 + a.length), a, 'line numbers of a');
        assert.deepEqual(other.slice(lineB - 1, lineB - 1 + b.length), b, 'line numbers of b');
      }
    }
  });
}
