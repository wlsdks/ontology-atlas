import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

import { foldUnitRun } from '../../ci/prepush-unit-record.mjs';
import { PENDING_NAME, RECORD_NAME, RESULTS_NAME, nextRecord, passedFiles, splitByRecord } from './unit-pass-record.mjs';

const TREE = 'b'.repeat(40);
const NODE = 'v24.0.0';
const TESTS = ['src/a.test.ts', 'src/b.test.ts', 'src/c.test.ts'];
const reachOf = (edges) => ({ testsReaching: (paths) => ({ unit: paths.flatMap((path) => edges[path] ?? []) }) });
const record = (passed, overrides = {}) => ({ version: 1, tree: TREE, node: NODE, passed, ...overrides });
const split = (overrides) => splitByRecord({
  tests: TESTS,
  record: record(['src/a.test.ts', 'src/b.test.ts']),
  changedSinceRecord: [],
  reach: reachOf({}),
  node: NODE,
  readsFiles: () => false,
  ...overrides,
});

test('a file that failed reruns while files that passed at an unchanged reach are reused', () => {
  assert.deepEqual(split({}).run, ['src/c.test.ts']);
  assert.deepEqual(split({}).reused, ['src/a.test.ts', 'src/b.test.ts']);
});

test('a change since the recorded run reruns the tests it reaches and the changed test itself', () => {
  const result = split({
    changedSinceRecord: ['src/value.ts', 'src/b.test.ts'],
    reach: reachOf({ 'src/value.ts': ['src/a.test.ts'] }),
  });
  assert.deepEqual(result.run, TESTS);
  assert.deepEqual(result.reused, []);
});

test('any doubt runs every planned test', () => {
  const everything = (overrides, reason) => {
    const result = split(overrides);
    assert.deepEqual(result.run, TESTS, reason);
    assert.deepEqual(result.reused, [], reason);
  };
  everything({ record: null }, 'no record');
  everything({ record: record(['src/a.test.ts'], { node: 'v22.0.0' }) }, 'another Node');
  everything({ record: record(['src/a.test.ts'], { version: 0 }) }, 'another record format');
  everything({ changedSinceRecord: null }, 'the recorded tree cannot be compared');
  for (const path of ['vitest.setup.ts', 'vitest.config.ts', 'pnpm-lock.yaml', 'messages/ko/library.json', 'docs/FEATURES.md', 'src/app/styles.css']) {
    everything({ changedSinceRecord: [path] }, `${path} is outside the import graph`);
  }
});

test('a test that reads files is never reused, since its imports do not name what it reads', () => {
  const result = split({ readsFiles: (path) => path === 'src/a.test.ts' });
  assert.deepEqual(result.reused, ['src/b.test.ts']);
});

test('the next record keeps reused files and adds only the files that passed now', () => {
  const root = '/repo';
  const report = { testResults: [
    { name: '/repo/src/c.test.ts', status: 'passed' },
    { name: '/repo/src/d.test.ts', status: 'failed' },
    { name: '/elsewhere/e.test.ts', status: 'passed' },
  ] };
  assert.deepEqual(passedFiles(report, root), ['src/c.test.ts']);
  assert.deepEqual(passedFiles(null, root), []);
  assert.deepEqual(
    nextRecord({ tree: TREE, node: NODE, reused: ['src/b.test.ts'], passed: ['src/c.test.ts'] }).passed,
    ['src/b.test.ts', 'src/c.test.ts'],
  );
});

test('a push after a failure plans only the failure and what the fix reaches', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'atlas-unit-record-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
  const put = (path, text) => { mkdirSync(dirname(join(cwd, path)), { recursive: true }); writeFileSync(join(cwd, path), text); };
  const repository = new URL('../../..', import.meta.url).pathname;
  const plan = () => execFileSync(process.execPath, [join(repository, 'scripts/ci/prepush-unit-plan.mjs'), `--base=${base}`], { cwd, encoding: 'utf8' }).trim();
  const fold = () => foldUnitRun({ gitDir: join(cwd, '.git'), root: cwd });
  const planned = (command) => [...command.matchAll(/'(src\/[^']+)'/g)].map((match) => match[1]);
  const report = (statuses) => writeFileSync(join(cwd, '.git', RESULTS_NAME), JSON.stringify({
    testResults: Object.entries(statuses).map(([path, status]) => ({ name: join(cwd, path), status })),
  }));

  git('init', '-q'); git('config', 'user.email', 'test@example.com'); git('config', 'user.name', 'Test');
  put('README.md', 'base\n'); git('add', '.'); git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  put('src/shared.ts', 'export const shared = 1;\n');
  put('src/other.ts', 'export const other = 1;\n');
  put('src/a.test.ts', "import { shared } from './shared';\n");
  put('src/b.test.ts', "import { other } from './other';\n");
  put('src/c.test.ts', "import { shared } from './shared';\n");
  git('add', '.'); git('commit', '-qm', 'change');

  assert.deepEqual(planned(plan()), ['src/a.test.ts', 'src/b.test.ts', 'src/c.test.ts'], 'no record runs every file');
  report({ 'src/a.test.ts': 'passed', 'src/b.test.ts': 'passed', 'src/c.test.ts': 'failed' });
  fold();
  assert.equal(existsSync(join(cwd, '.git', PENDING_NAME)), false);
  assert.deepEqual(JSON.parse(readFileSync(join(cwd, '.git', RECORD_NAME), 'utf8')).passed, ['src/a.test.ts', 'src/b.test.ts']);

  put('src/c.test.ts', "import { shared } from './shared';\nexport {};\n");
  git('commit', '-qam', 'fix the failing test');
  assert.deepEqual(planned(plan()), ['src/c.test.ts'], 'only the failure reruns');

  put('src/shared.ts', 'export const shared = 2;\n');
  git('commit', '-qam', 'change what two tests import');
  assert.deepEqual(planned(plan()), ['src/a.test.ts', 'src/c.test.ts'], 'a change reruns what it reaches');

  put('vitest.setup.ts', '\n');
  git('add', '.'); git('commit', '-qm', 'change the setup');
  assert.deepEqual(planned(plan()), ['src/a.test.ts', 'src/b.test.ts', 'src/c.test.ts'], 'a change outside the graph runs everything');
});
