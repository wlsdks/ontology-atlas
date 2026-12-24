import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import {
  focusedTestTargets,
  runFocusedNodeTest,
} from './run-focused-node-test.mjs';

const SCRIPT = 'scripts/ci/run-focused-node-test.mjs';

function withFixture(body, callback) {
  const root = mkdtempSync(join(tmpdir(), 'ontology-atlas-focused-test-'));
  const file = join(root, 'fixture.test.mjs');
  try {
    writeFileSync(file, body);
    return callback(file);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function run(args) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('NODE_TEST')) {
      delete env[key];
    }
  }
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: process.cwd(),
    env,
    encoding: 'utf-8',
  });
}

describe('focused node test wrapper', () => {
  it('ignores node test option values when deriving focused targets', () => {
    assert.deepEqual(
      focusedTestTargets([
        '--test-name-pattern',
        'target case',
        '--test-concurrency',
        '1',
        '--test-timeout',
        '1000',
        '--test-reporter=spec',
        '--test-shard',
        '1/2',
        'fixture.test.mjs',
      ]),
      ['fixture.test.mjs'],
    );
  });

  it('does not leak option values as targets when a split option value is missing', () => {
    assert.deepEqual(
      focusedTestTargets(['--test-name-pattern', '--test-timeout', '1000']),
      [],
    );
  });

  it('refuses to start a run whose match it could not prove', () => {
    const named = ['--test-name-pattern', 'target case'];
    for (const [argv, NODE_OPTIONS, reason] of [
      [['fixture.test.mjs'], '', /--test-name-pattern is required for fixture\.test\.mjs/],
      [['--test-name-pattern', '--test-timeout', '1000'], '', /--test-name-pattern is required;/],
      [[...named, '--test-concurrency', '1', '--test-timeout', '1000'], '', /at least one test target is required/],
      // Only the default TAP reporter prints the counts the wrapper reads.
      [[...named, '--test-reporter=spec', 'fixture.test.mjs'], '', /--test-reporter is not supported/],
      [[...named, '--test-reporter-destination', 'out.txt', 'fixture.test.mjs'], '', /--test-reporter-destination is not supported/],
      [[...named, 'fixture.test.mjs'], '--test-reporter=spec', /--test-reporter from NODE_OPTIONS is not supported/],
    ]) {
      const diagnostics = [];
      const exitCode = runFocusedNodeTest({
        argv,
        env: { NODE_OPTIONS },
        stderr: { write: (text) => diagnostics.push(text) },
        stdout: { write() {} },
        spawn() {
          throw new Error(`node --test started for ${argv.join(' ')}`);
        },
      });
      assert.equal(exitCode, 2, argv.join(' '));
      assert.match(diagnostics.join(''), reason);
    }
  });

  it('passes through a focused run that executes at least one test', () => {
    withFixture(
      "import test from 'node:test';\ntest('target case', () => {});\ntest('other case', () => {});\n",
      (file) => {
        const result = run(['--test-name-pattern', 'target case', file]);

        assert.equal(result.status, 0, result.stderr);
        assert.match(result.stdout, /# pass 1/);
        assert.match(result.stdout, /\[focused-node-test\] pattern=target case targets=.+fixture\.test\.mjs matched=1 tests=1 pass=1 fail=0 cancelled=0 skipped=0/);
      },
    );
  });

  it('fails when a focused pattern matches zero tests even though node exits cleanly', () => {
    withFixture("import test from 'node:test';\ntest('target case', () => {});\n", (file) => {
      const result = run(['--test-name-pattern', 'missing case', file]);

      assert.equal(result.status, 1);
      assert.match(result.stdout, /# pass 1/);
      assert.match(result.stderr, new RegExp(`no tests matched --test-name-pattern=missing case in ${file}`));
    });
  });

  it('prints matched counts when a focused matched test fails', () => {
    withFixture(
      "import test from 'node:test';\ntest('target case', () => { throw new Error('boom'); });\ntest('other case', () => {});\n",
      (file) => {
        const result = run(['--test-name-pattern', 'target case', file]);

        assert.equal(result.status, 1);
        assert.match(result.stdout, /# fail 1/);
        assert.match(result.stdout, /\[focused-node-test\] pattern=target case targets=.+fixture\.test\.mjs matched=1 tests=1 pass=0 fail=1 cancelled=0 skipped=0/);
      },
    );
  });

  it('separates setup failures from focused matched tests', () => {
    withFixture("throw new Error('setup boom');\n", (file) => {
      const result = run(['--test-name-pattern', 'target case', file]);

      assert.equal(result.status, 1);
      assert.match(result.stdout, /# fail 1/);
      assert.match(result.stdout, /\[focused-node-test\] pattern=target case targets=.+fixture\.test\.mjs matched=0 tests=1 pass=0 fail=1 cancelled=0 skipped=0 setupFailures=1/);
    });
  });

  it('reports node --test signal exits with the focused target path', () => {
    const diagnostics = [];
    const exitCode = runFocusedNodeTest({
      argv: ['--test-name-pattern', 'target case', 'fixture.test.mjs'],
      stderr: { write: (text) => diagnostics.push(text) },
      stdout: { write() {} },
      spawn() {
        return { status: null, signal: 'SIGTERM', stdout: '', stderr: '' };
      },
    });

    assert.equal(exitCode, 1);
    assert.deepEqual(diagnostics, [
      '[focused-node-test] node --test terminated by SIGTERM in fixture.test.mjs\n',
    ]);
  });

  it('reports missing node --test exit status with the focused target path', () => {
    const diagnostics = [];
    const exitCode = runFocusedNodeTest({
      argv: ['--test-name-pattern=target case', 'fixture.test.mjs'],
      stderr: { write: (text) => diagnostics.push(text) },
      stdout: { write() {} },
      spawn() {
        return { status: null, signal: null, stdout: '', stderr: '' };
      },
    });

    assert.equal(exitCode, 1);
    assert.deepEqual(diagnostics, [
      '[focused-node-test] node --test ended without an exit status in fixture.test.mjs\n',
    ]);
  });
});
