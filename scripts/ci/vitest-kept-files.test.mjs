import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { createPassStore } from '../lib/ci/check-passes.mjs';
import { createKeptFiles, isNamed, wholeRunReason } from './vitest-kept-files.mjs';

const module = (moduleId, { state = 'passed', flaky = false } = {}) => ({
  moduleId,
  state: () => state,
  children: { allTests: () => [{ result: () => ({ state }), diagnostic: () => ({ flaky }) }] },
  diagnostic: () => ({ environmentSetupDuration: 0, prepareDuration: 0, collectDuration: 0, setupDuration: 0, duration: 10 }),
});

function checkout(t) {
  const root = mkdtempSync(join(tmpdir(), 'atlas-kept-files-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (path, text) => writeFileSync(join(root, path), text);
  const store = createPassStore(join(root, 'store'));
  /** One run: which files it ran, each ending as `outcomes` says or passing. */
  const run = (files, { filters = ['src'], outcomes = {}, during = () => {} } = {}) => {
    const kept = createKeptFiles({ root, filters, store, env: {}, say: () => {} });
    const left = kept.leaveOut(files.map((file) => ({ moduleId: join(root, file) })));
    during();
    const ran = left.map((spec) => spec.moduleId.slice(root.length + 1));
    kept.record(ran.map((file) => module(join(root, file), outcomes[file])));
    return ran;
  };
  return { write, run, root };
}

function threeTests(t) {
  const made = checkout(t);
  mkdirSync(join(made.root, 'src'));
  mkdirSync(join(made.root, 'messages'));
  for (const file of ['vitest.config.ts', 'vite.config.ts']) made.write(file, 'export default {};\n');
  for (const name of ['a', 'b', 'c']) {
    made.write(`src/${name}.ts`, `export const ${name} = 1;\n`);
    made.write(`src/${name}.test.ts`, `import { ${name} } from './${name}';\n${name};\n`);
  }
  return { ...made, files: ['src/a.test.ts', 'src/b.test.ts', 'src/c.test.ts'] };
}

test('only the files an edit reaches run again', (t) => {
  const { write, run, files } = threeTests(t);
  assert.deepEqual(run(files), files);
  assert.equal(run(files).length, 1, 'one file runs, as Vitest fails a run without any');
  write('src/b.ts', 'export const b = 2;\n');
  assert.deepEqual(run(files), ['src/b.test.ts']);
});

test('a failed, flaky or changed-while-running file is not kept', (t) => {
  const { write, run, files } = threeTests(t);
  run(files, {
    outcomes: { 'src/a.test.ts': { state: 'failed' }, 'src/b.test.ts': { flaky: true } },
    during: () => write('src/c.ts', 'export const c = 3;\n'),
  });
  assert.deepEqual(run(files), files);
});

test('a file the run names runs whatever it did before', (t) => {
  const { run, files } = threeTests(t);
  run(files);
  assert.deepEqual(run([files[0]], { filters: ['./src/a.test.ts:12'] }), [files[0]]);
  assert.equal(isNamed('src/a.test.ts', ['src/a']), false);
});

test('a file that reads outside its imports always runs', (t) => {
  const { write, run, files } = threeTests(t);
  write('src/a.ts', "import { readFileSync } from 'node:fs';\nexport const a = readFileSync;\n");
  run(files);
  assert.ok(run(files).includes('src/a.test.ts'));
});

test('CI, a watch and an option that narrows a file run everything and keep nothing', () => {
  const options = { '--': [], color: true, run: true, maxWorkers: 4 };
  assert.equal(wholeRunReason({ options, env: {} }), null);
  assert.equal(wholeRunReason({ options, env: { CI: '1' } }), 'CI');
  assert.equal(wholeRunReason({ options: { ...options, testNamePattern: 'x' }, env: {} }), 'testNamePattern');
  assert.equal(wholeRunReason({ options: { ...options, coverage: true }, env: {} }), 'coverage');
  assert.equal(wholeRunReason({ options: { '--': [] }, env: {} }), 'watch');
});
