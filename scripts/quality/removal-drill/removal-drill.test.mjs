import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { giveOwnGitHome } from '../../lib/test-git/own-git-config.mjs';
import { cleanEnv } from '../fail-first/old-worktree.mjs';
import { placesOf, reportLines, summaryOf } from './places.mjs';
import { drill, pickFeature } from './removal-drill.mjs';

const MODULES = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'node_modules');
giveOwnGitHome();
const env = cleanEnv(process.env);
let root;
let report;
const git = (...args) => execFileSync('git', ['-c', 'user.email=fixture@example.com', '-c', 'user.name=fixture', '-c', 'commit.gpgsign=false', ...args], { cwd: root, env, encoding: 'utf8' });
const write = (files) => {
  for (const [file, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    if (body === null) rmSync(join(root, file));
    else writeFileSync(join(root, file), body);
  }
};

before(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'removal-drill-repo-')));
  git('init', '-q', '-b', 'main');
  symlinkSync(MODULES, join(root, 'node_modules'));
  writeFileSync(join(root, '.git', 'info', 'exclude'), 'node_modules\n*.tsbuildinfo\n');
  write({
    'tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, noEmit: true, types: [], module: 'esnext', moduleResolution: 'bundler' }, include: ['src'] }),
    'src/lamp.ts': "export const lamp = 'on';\n",
    'src/desk.ts': "import { lamp } from './lamp';\nexport const desk = [lamp];\n",
    'src/keys.ts': "export const keys = ['desk', 'lamp'];\n",
    'src/note.ts': '// The lamp stands here.\nexport const note = 1;\n',
    'docs/desk.md': 'A desk with a lamp.\n',
  });
  git('add', '.');
  git('commit', '-q', '-m', 'feat(desk): put a lamp on it');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  write({ 'src/lamp.ts': null, 'src/desk.ts': 'export const desk = [];\n', 'src/keys.ts': "export const keys = ['desk'];\n", 'src/note.ts': 'export const note = 1;\n', 'docs/desk.md': 'A desk.\n' });
  report = await drill({ cwd: root, env });
});
after(() => rmSync(root, { recursive: true, force: true }));

test('names a place a check notices, and calls silent the one that none does', () => {
  const verdicts = Object.fromEntries(report.places.map(({ name, verdict }) => [name, verdict]));
  assert.deepEqual(verdicts, { 'docs/desk.md': 'not judged', 'src/desk.ts': 'named', 'src/keys.ts': 'silent', 'src/note.ts': 'comment' });
  assert.match(report.places.find(({ name }) => name === 'src/desk.ts').why, /^types: src\/desk\.ts.*TS2307/);
  assert.deepEqual(summaryOf(report), { own: 1, edited: 4, hunks: 4, judged: 2, silent: 1, silentPercent: 50, comments: 1, notJudged: 1 });
  assert.deepEqual(report.without, ['dead code', 'lint'], 'a check this small repository lacks is told');
  assert.match(reportLines(report)[2], /^silent +src\/keys\.ts/);
});

test('leaves the removal as it was, not committed, and no copy behind', () => {
  assert.equal(readFileSync(join(root, 'src/desk.ts'), 'utf8'), 'export const desk = [];\n');
  assert.equal(git('diff', '--cached', '--name-only'), '');
  assert.equal(git('worktree', 'list').trim().split('\n').length, 1);
});

test('counts the words of one namespace once, and leaves a file the removal wrote out', () => {
  const rows = [{ status: 'M', path: 'messages/en/desk.json' }, { status: 'M', path: 'messages/ko/desk.json' }, { status: 'A', path: 'src/none.ts' }, { status: 'D', path: 'src/lamp.ts' }];
  const { own, places } = placesOf(rows, { hunksOf: () => 2, textOf: () => '{}' });
  assert.deepEqual(own, ['src/lamp.ts']);
  assert.deepEqual(places.map(({ name, hunks, isNew }) => [name, hunks, isNew]), [['messages/*/desk.json', 2, false], ['src/none.ts', 2, true]]);
});

test('draws among the features that changed the app', () => {
  const drawn = pickFeature({ days: 30, cwd: root, env, draw: (of) => of - 1 });
  assert.equal(drawn.of, 1);
  assert.match(drawn.feature, /feat\(desk\): put a lamp on it$/);
});
