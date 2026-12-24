import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';

import {
  boundedClosure, createPassStore, environmentFingerprint, generatedFingerprint, stepInputs, stepKey,
} from './check-passes.mjs';

function fixture(files, run) {
  const root = mkdtempSync(join(tmpdir(), 'check-passes-'));
  try {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    return run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const BASE = {
  'package.json': JSON.stringify({ scripts: { knip: 'node knip.mjs', 'acp:registry:check': 'node build.mjs --check', fetcher: 'curl x' } }),
  'tsconfig.base.json': JSON.stringify({ compilerOptions: { paths: { '@/*': ['./src/*'] } } }),
  'src/a.ts': 'export const a = 1;\n',
  'src/a.test.ts': "import { a } from '@/a';\nimport { it } from 'vitest';\nit('a', () => a);\n",
  'src/fs.ts': "import { readFileSync } from 'node:fs';\nexport const b = readFileSync;\n",
  'src/fs.test.ts': "import { b } from './fs';\nb;\n",
  'src/lost.test.ts': "import { gone } from './gone';\ngone;\n",
  'messages/en/common.json': '{}\n',
};

describe('stepInputs', () => {
  it('bounds a unit test by its aliased import closure plus the message parts', () => fixture(BASE, (root) => {
    assert.deepEqual(stepInputs('pnpm exec vitest run src/a.test.ts', { root }), {
      cache: true, scope: 'files', files: ['messages/en/common.json', 'src/a.test.ts', 'src/a.ts'],
    });
  }));

  it('holds the setup files the Vitest configuration names as text, and what they import', () => fixture({
    ...BASE,
    'vitest.config.ts': "export default { test: { globalSetup: ['./scripts/compose.mjs'], setupFiles: [] } };\n",
    'scripts/compose.mjs': "import { join } from './join.mjs';\njoin();\n",
    'scripts/join.mjs': 'export const join = () => {};\n',
  }, (root) => {
    const inputs = stepInputs('pnpm exec vitest run src/a.test.ts', { root });
    assert.equal(inputs.scope, 'files');
    for (const path of ['scripts/compose.mjs', 'scripts/join.mjs']) assert.ok(inputs.files.includes(path), path);
    rmSync(join(root, 'scripts/compose.mjs'));
    assert.deepEqual(stepInputs('pnpm exec vitest run src/a.test.ts', { root }), { cache: true, scope: 'tree' }, 'a setup file that is gone leaves the shape untold');
  }));

  it('falls back to the whole tree when a source reaches the file system or an import does not resolve', () => fixture(BASE, (root) => {
    for (const command of ['pnpm exec vitest run src/fs.test.ts', 'pnpm exec vitest run src/lost.test.ts',
      'pnpm exec vitest run tests/contract/x.contract.test.ts', 'pnpm exec vitest related --run src/a.ts',
      'pnpm exec eslint --max-warnings 0 src/a.ts', 'pnpm knip']) {
      assert.deepEqual(stepInputs(command, { root }), { cache: true, scope: 'tree' }, command);
    }
  }));

  it('never caches browsers, Rust, network or commands it cannot classify', () => fixture(BASE, (root) => {
    for (const command of ['pnpm exec playwright test tests/e2e/a.spec.ts', 'pnpm mcp:build-binary && cargo clippy',
      'pnpm acp:registry:check', 'pnpm fetcher', 'echo hi', 'pnpm knip && echo done', 'pnpm unknown-script']) {
      assert.equal(stepInputs(command, { root }).cache, false, command);
    }
    assert.equal(stepInputs('node --test scripts/ci/run-playwright-ci.test.mjs', { root }).cache, true,
      'a file name is not a browser');
  }));

  it('never caches a generator, alone or chained, so a fresh worktree on the same tree still builds', () => fixture(BASE, (root) => {
    const scripts = { 'docs-vault:build': 'node build.mjs', 'messages:build': 'node messages.mjs', knip: 'node knip.mjs' };
    for (const command of ['pnpm docs-vault:build', 'pnpm messages:build', 'pnpm knip && pnpm docs-vault:build']) {
      assert.equal(stepInputs(command, { root, scripts }).cache, false, command);
    }
  }));
});

describe('stepKey', () => {
  it('changes with the command, an input file, the Node version and a behaviour-changing variable only', () => fixture(BASE, (root) => {
    const inputs = stepInputs('pnpm exec vitest run src/a.test.ts', { root });
    const key = (options = {}) => stepKey('pnpm exec vitest run src/a.test.ts', inputs, { root, env: {}, version: 'v24', ...options });
    const first = key();
    assert.equal(key(), first);
    assert.equal(key({ env: { HOME: '/elsewhere' } }), first);
    assert.notEqual(key({ env: { TZ: 'UTC' } }), first);
    assert.notEqual(key({ env: { ATLAS_FLAG: '1' } }), first);
    assert.notEqual(key({ version: 'v25' }), first);
    writeFileSync(join(root, 'src/a.ts'), 'export const a = 2;\n');
    assert.notEqual(key(), first);
  }));

  it('changes with the packages that are installed, which a merge leaves behind the lockfile', () => fixture({ ...BASE, 'node_modules/.pnpm/lock.yaml': 'one\n' }, (root) => {
    const command = 'pnpm exec vitest run src/a.test.ts';
    const key = () => stepKey(command, stepInputs(command, { root }), { root });
    const before = key();
    writeFileSync(join(root, 'node_modules/.pnpm/lock.yaml'), 'two\n');
    assert.notEqual(key(), before);
  }));

  it('keys a tree-scoped step on the tree and refuses one without it', () => fixture(BASE, (root) => {
    const tree = { cache: true, scope: 'tree' };
    assert.equal(stepKey('pnpm knip', tree, { root, tree: null }), null);
    assert.notEqual(stepKey('pnpm knip', tree, { root, tree: 'a' }), stepKey('pnpm knip', tree, { root, tree: 'b' }));
    assert.equal(stepKey('echo', { cache: false }, { root, tree: 'a' }), null);
  }));

  it('keys a tree-scoped step on the git-ignored generated output the tree cannot see', () => fixture(BASE, (root) => {
    const tree = { cache: true, scope: 'tree' };
    const key = () => stepKey('pnpm knip', tree, { root, tree: 'a' });
    const absent = key();
    mkdirSync(join(root, 'src/entities/docs-vault/data'), { recursive: true });
    writeFileSync(join(root, 'src/entities/docs-vault/data/content.json'), '{"n":1}\n');
    const built = key();
    assert.notEqual(built, absent, 'output appearing changes the key');
    writeFileSync(join(root, 'src/entities/docs-vault/data/content.json'), '{"n":2}\n');
    assert.notEqual(key(), built, 'changed output changes the key');
    const composite = generatedFingerprint(root);
    writeFileSync(join(root, 'messages/en.json'), '{}\n');
    assert.notEqual(generatedFingerprint(root), composite, 'a message composite counts');
    writeFileSync(join(root, 'messages/en/other.json'), '{}\n');
    assert.equal(generatedFingerprint(root), generatedFingerprint(root));
    assert.equal(stepKey('pnpm knip', tree, { root, tree: 'a', generated: 'g' }),
      stepKey('pnpm knip', tree, { root, tree: 'a', generated: 'g' }));
  }));

  it('lists only allowlisted variables in the fingerprint', () => {
    assert.equal(environmentFingerprint({ PATH: '/bin', CI: '1', OATLAS_X: 'y' }, 'v1'), 'node=v1\nCI=1\nOATLAS_X=y');
  });
});

describe('boundedClosure', () => {
  it('follows relative and aliased imports', () => fixture(BASE, (root) => {
    assert.deepEqual(boundedClosure(['src/a.test.ts'], { root }), { bounded: true, files: ['src/a.test.ts', 'src/a.ts'] });
  }));
});

describe('createPassStore', () => {
  it('finds a recorded pass, prunes the oldest beyond its bound and remembers the last failures', () => fixture({}, (root) => {
    const store = createPassStore(join(root, 'store'), { max: 2, now: () => new Date('2026-12-11T10:00:00Z') });
    assert.equal(store.find('k1'), null);
    for (const [index, key] of ['k1', 'k2', 'k3'].entries()) {
      store.record(key, `command ${key}`);
      const at = new Date(Date.UTC(2026, 11, 11, 10, index));
      utimesSync(join(root, 'store/passes', `${key}.json`), at, at);
    }
    assert.deepEqual(store.find('k3'), { command: 'command k3', at: '2026-12-11T10:00:00.000Z' });
    assert.equal(store.prune(), 1);
    assert.deepEqual(readdirSync(join(root, 'store/passes')).sort(), ['k2.json', 'k3.json']);
    store.noteOutcome('pnpm a', false);
    store.noteOutcome('pnpm b', false);
    store.noteOutcome('pnpm a', true);
    assert.deepEqual([...store.recentFailures()], ['pnpm b']);
  }));

  it('is absent without a directory, so a run without Git records nothing', () => {
    assert.equal(createPassStore(null), null);
  });
});
