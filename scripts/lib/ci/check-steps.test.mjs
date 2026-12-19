import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { batchSteps, leftForIntegration, orderSteps, parseStep, stepTier } from './check-steps.mjs';

const rows = (...commands) => commands.map((command) => ({ command }));

describe('parseStep', () => {
  it('reads files and flags of the runners it may batch', () => {
    assert.deepEqual(parseStep('pnpm exec vitest run src/a.test.ts --passWithNoTests'), {
      kind: 'vitest-run', prefix: 'pnpm exec vitest run', files: ['src/a.test.ts'], flags: ['--passWithNoTests'],
      command: 'pnpm exec vitest run src/a.test.ts --passWithNoTests',
    });
    assert.equal(parseStep('node --test scripts/a.test.mjs').prefix, 'node --test');
    assert.equal(parseStep('pnpm exec node --test scripts/a.test.mjs').prefix, 'pnpm exec node --test');
  });

  it('leaves quoting, chains and globs unparsed rather than guessing', () => {
    for (const command of [
      "pnpm exec vitest run src/a.test.ts --exclude='tests/contract/**'",
      'pnpm exec vitest run src/a.test.ts && pnpm knip',
      'pnpm exec vitest run',
      'pnpm knip',
    ]) assert.equal(parseStep(command).kind, 'other', command);
  });
});

describe('batchSteps', () => {
  it('merges one runner with the same flags at the first member, keeping every file once', () => {
    const entries = batchSteps(rows(
      'pnpm exec vitest run src/a.test.ts',
      'pnpm knip',
      'pnpm exec vitest run src/b.test.tsx src/a.test.ts',
      'pnpm exec node --test scripts/x.test.mjs',
      'pnpm exec node --test scripts/y.test.mjs',
      'node --test scripts/z.test.mjs',
    ));
    assert.deepEqual(entries.map((entry) => entry.command), [
      'pnpm exec vitest run src/a.test.ts src/b.test.tsx',
      'pnpm knip',
      'pnpm exec node --test scripts/x.test.mjs scripts/y.test.mjs',
      'node --test scripts/z.test.mjs',
    ]);
    assert.deepEqual(entries[0].members.map((member) => member.command), [
      'pnpm exec vitest run src/a.test.ts', 'pnpm exec vitest run src/b.test.tsx src/a.test.ts',
    ]);
  });

  it('never merges different flags, reporter flags or a performance file', () => {
    const input = rows(
      'pnpm exec vitest run src/a.test.ts',
      'pnpm exec vitest run src/b.test.ts --passWithNoTests',
      'pnpm exec vitest run src/c.test.ts --reporter=dot',
      'pnpm exec vitest run src/d.perf.test.ts',
      'pnpm exec node --test --test-name-pattern=one scripts/x.test.mjs',
    );
    assert.deepEqual(batchSteps(input).map((entry) => entry.command), input.map((row) => row.command));
    assert.ok(batchSteps(input).every((entry) => entry.kind === 'single'));
  });
});

describe('orderSteps', () => {
  it('runs generators, then last failures, fast static checks, tests and slow steps, stable inside a tier', () => {
    const input = rows(
      'pnpm exec playwright test tests/e2e/a.spec.ts',
      'pnpm exec vitest run src/a.test.ts',
      'pnpm docs-vault:build',
      'pnpm knip',
      'pnpm test:records',
      'pnpm exec eslint --max-warnings 0 src/a.ts',
      'pnpm mcp:build-binary && cargo clippy --workspace',
      'pnpm docs:meta && pnpm docs:move -- --check',
    );
    assert.deepEqual(orderSteps(input, { recentFailures: new Set(['pnpm test:records']) }).map((row) => row.command), [
      'pnpm docs-vault:build',
      'pnpm test:records',
      'pnpm knip',
      'pnpm exec eslint --max-warnings 0 src/a.ts',
      'pnpm docs:meta && pnpm docs:move -- --check',
      'pnpm exec vitest run src/a.test.ts',
      'pnpm exec playwright test tests/e2e/a.spec.ts',
      'pnpm mcp:build-binary && cargo clippy --workspace',
    ]);
  });

  it('keeps a build and the spec that needs it as one step in the slow tier', () => {
    assert.equal(stepTier('pnpm build:unless-built && PLAYWRIGHT_STATIC=1 pnpm exec playwright test a.spec.ts'), 3);
    assert.equal(stepTier('node --test scripts/ci/run-playwright-ci.test.mjs'), 2, 'a unit test named after Playwright starts no browser');
    assert.equal(stepTier('something unknown'), 2);
    assert.equal(stepTier('pnpm messages:build', { recentFailures: new Set(['pnpm messages:build']) }), -1);
    assert.equal(stepTier('pnpm messages:build-check'), 2, 'only the generator itself');
  });
});

describe('leftForIntegration', () => {
  it('leaves a slice its fast gates and the proof of its own crates, however slow', () => {
    for (const command of [
      'pnpm exec eslint --max-warnings 0 src/a.ts',
      'pnpm exec vitest related --run src/a.ts',
      'pnpm typecheck',
      'pnpm test:contracts',
      'pnpm rust:test -p vault-document',
      'pnpm mcp:build-binary && pnpm rust:test -p ontology-atlas',
      'pnpm mcp:build-binary && cargo clippy --workspace && cargo fmt --all --check',
      'cargo test -p confined-files --test family_boundary',
    ]) assert.equal(leftForIntegration(command), false, command);
  });

  it('leaves every other slow step and whole-tree sweep to the integration tree', () => {
    for (const command of [
      'pnpm exec playwright test tests/e2e/a.spec.ts',
      'cargo build --release -p mcp-server && pnpm mcp:program-size:check',
      'pnpm build:unless-built && pnpm desktop:perf',
      'pnpm knip',
      'pnpm test:mcp:unit',
    ]) assert.equal(leftForIntegration(command), true, command);
  });
});
