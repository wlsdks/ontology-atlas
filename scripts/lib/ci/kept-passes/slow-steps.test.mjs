import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { createPassStore } from '../check-passes.mjs';
import { checkout, diskSnapshot, GRAPH } from './fixture-checkout.mjs';
import { endsTheRun, runSlowStep, splitSlowSteps } from './slow-steps.mjs';

const E2E = (name) => `tests/e2e/${name}.spec.ts`;
const BUILD = 'pnpm build:unless-built';
const MCP = 'pnpm mcp:build-binary';
const CLIPPY = 'cargo clippy --manifest-path src-tauri/Cargo.toml --workspace --all-targets -- -D warnings';
const FMT = 'cargo fmt --manifest-path src-tauri/Cargo.toml --all --check';

/** Plays the programs: `failing` and `flaky` name specs or crates, `during` runs while they do. */
async function play({ root }, command, { failing = [], flaky = [], buildCode = 0, during = () => {}, ...extra } = {}) {
  const ran = [];
  const said = [];
  const [row] = splitSlowSteps([{ command }]);
  const run = (line) => {
    ran.push(line);
    if (line === BUILD || line === MCP) return buildCode;
    during();
    const report = /PLAYWRIGHT_JSON_OUTPUT_FILE=(\S+)/.exec(line)?.[1];
    const files = line.split(' ').filter((token) => token.endsWith('.spec.ts'));
    if (report) {
      const tests = (file) => [failing.includes(file) ? { status: 'unexpected', results: [{ retry: 0, duration: 1 }] }
        : flaky.includes(file) ? { status: 'flaky', results: [{ retry: 0 }, { retry: 1 }] } : { status: 'expected', results: [{ retry: 0, duration: 1 }] }];
      writeFileSync(report, JSON.stringify({
        config: { rootDir: join(root, 'tests/e2e') }, errors: [],
        suites: files.map((file) => ({ file: file.slice('tests/e2e/'.length), specs: [{ tests: tests(file) }] })),
      }));
    }
    return failing.length > 0 ? 1 : 0;
  };
  const result = await runSlowStep(row, {
    root, env: {}, store: createPassStore(join(root, '.git/passes')), run, say: (line) => said.push(line),
    snapshotOf: diskSnapshot,
    options: {
      version: 'v24', listening: () => null, versions: () => '1', siteData: () => '1',
      tools: () => '1', workspace: () => GRAPH, personal: () => '',
    }, ...extra,
  });
  const specs = ran.flatMap((line) => line.split(' ')).filter((token) => token.endsWith('.spec.ts'));
  return { ...result, ran, specs, said: said.join('\n') };
}

const SPECS = `${BUILD} && PLAYWRIGHT_STATIC=1 pnpm exec playwright test ${E2E('a')} ${E2E('b')}`;

describe('a browser run', () => {
  it('starts only the spec files without a kept pass, and after one failure only that file', () => checkout(async (ctx) => {
    const failed = await play(ctx, SPECS, { failing: [E2E('b')] });
    assert.equal(failed.code, 1);
    assert.equal(failed.rerun, `${BUILD} && PLAYWRIGHT_STATIC=1 pnpm exec playwright test ${E2E('b')}`);
    ctx.write(E2E('b'), "import './harness';\n1;\n");
    const fixed = await play(ctx, SPECS);
    assert.deepEqual([fixed.code, fixed.specs], [0, [E2E('b')]]);
    assert.match(fixed.said, /skip 1 of 2 spec files/);
    const again = await play(ctx, SPECS);
    assert.deepEqual([again.code, again.ran, again.skipped], [0, [BUILD], 2]);
    assert.deepEqual((await play(ctx, SPECS, { fresh: true })).specs, [E2E('a'), E2E('b')], '--fresh reads no record');
  }));

  it('keeps no pass that needed a retry, sampled time, or whose files changed while it ran', () => checkout(async (ctx) => {
    await play(ctx, SPECS, { flaky: [E2E('a')] });
    assert.deepEqual((await play(ctx, SPECS)).specs, [E2E('a')], 'the retried file runs again, the steady one does not');

    const timed = `PLAYWRIGHT_STATIC=1 pnpm exec playwright test ${E2E('timed')}`;
    await play(ctx, timed);
    assert.deepEqual((await play(ctx, timed)).specs, [E2E('timed')]);

    ctx.write('samples/shop/cart.md', 'before\n');
    await play(ctx, SPECS, { during: () => ctx.write('samples/shop/cart.md', 'during\n') });
    ctx.write('samples/shop/cart.md', 'before\n');
    assert.deepEqual((await play(ctx, SPECS)).specs, [E2E('a'), E2E('b')], 'the run did not prove what it started on');
  }));

  it('ends at a failed build without starting a spec', () => checkout(async (ctx) => {
    const result = await play(ctx, SPECS, { buildCode: 3 });
    assert.deepEqual([result.code, result.build, result.rerun, result.ran], [3, true, BUILD, [BUILD]]);
  }));
});

describe('a Rust run', () => {
  it('lints only the crates a change can reach, and builds nothing when none is left', () => checkout(async (ctx) => {
    const command = `${MCP} && ${CLIPPY}`;
    const first = await play(ctx, command);
    assert.match(first.ran[1], / -p alone -p base -p climber -p user --all-targets /);
    assert.match(first.said, /^climber counts every file as its input until declared-climbs\.mjs says what this reads: src-tauri\/crates\/climber\/src\/lib\.rs: /m);
    assert.deepEqual((await play(ctx, command)).ran, []);
    ctx.write('src-tauri/crates/base/src/lib.rs', 'pub fn base() {}\n');
    assert.match((await play(ctx, command)).ran[1], / -p base -p climber -p user --all-targets /);
  }));

  it('keeps nothing from a failed lint, which names no crate', () => checkout(async (ctx) => {
    await play(ctx, CLIPPY, { failing: ['base'] });
    assert.match((await play(ctx, CLIPPY)).ran[0], / -p alone -p base -p climber -p user /);
  }));
});

describe('splitSlowSteps', () => {
  it('gives each slow part its own row with the builds before it, and leaves every other chain whole', () => {
    const rows = splitSlowSteps([
      { command: `${MCP} && ${CLIPPY} && ${FMT}` }, { command: 'pnpm bridge' }, { command: `${BUILD} && pnpm desktop:perf` },
      { command: 'pnpm docs:meta && pnpm docs:move -- --check' }, { command: 'pnpm bare' },
    ], { bare: 'vitest run src/x && node scripts/ci/rust-test.mjs --workspace', bridge: `pnpm exec vitest run src/x && ${MCP} && node scripts/ci/rust-test.mjs --workspace` });
    assert.deepEqual(rows.map((row) => [row.command, row.prepare ?? [], row.slow?.kind ?? null]), [
      [CLIPPY, [MCP], 'rust-clippy'], [FMT, [], null],
      ['pnpm exec vitest run src/x', [], null], ['node scripts/ci/rust-test.mjs --workspace', [MCP], 'rust-test'],
      ['pnpm desktop:perf', [BUILD], null], ['pnpm docs:meta && pnpm docs:move -- --check', [], null],
      ['pnpm bare', [], null],
    ]);
  });

  it('ends the run on a build or the type check, not on a test or a lint', () => {
    for (const command of [BUILD, MCP, 'pnpm build', 'pnpm typecheck']) assert.equal(endsTheRun(command), true, command);
    for (const command of ['pnpm knip', FMT, 'pnpm exec vitest run a.test.ts']) assert.equal(endsTheRun(command), false, command);
  });
});
