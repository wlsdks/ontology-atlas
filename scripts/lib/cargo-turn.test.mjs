import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { cargoInTurn, phasesOf, targetOf } from './cargo-turn.mjs';

const words = (text) => text.split(' ');
const phases = (text) => {
  const { builds, runs } = phasesOf(words(text));
  return [builds?.join(' ') ?? null, runs?.join(' ') ?? null];
};

describe('what of a cargo call compiles', () => {
  it('builds tests in the turn and runs them after it', () => {
    assert.deepEqual(phases('test -p a --test b -- --nocapture c'), ['test -p a --test b --no-run', 'test -p a --test b -- --nocapture c']);
    assert.deepEqual(phases('+stable test -p a'), ['+stable test -p a --no-run', '+stable test -p a']);
    assert.deepEqual(
      phases('nextest run --manifest-path m --no-fail-fast --test-threads 2 --retries=1 -p a name'),
      ['nextest run --manifest-path m -p a name --no-run', 'nextest run --manifest-path m --no-fail-fast --test-threads 2 --retries=1 -p a name'],
    );
  });

  it('keeps the turn for a call that compiles to its end, or that it does not know', () => {
    for (const call of ['clippy --workspace -- -D warnings', 'build --release', 'test --doc -p a', 'test --no-run', 'nextest list', '--locked test', 'something']) {
      assert.deepEqual(phases(call), [call, null], call);
    }
  });

  it('asks for no turn where nothing compiles', () => {
    for (const call of ['fmt --check', 'metadata --format-version 1', '--version', 'nextest --version']) assert.deepEqual(phases(call), [null, call], call);
  });
});

describe('a cargo call in its turn', () => {
  const env = { CI: '1', PATH: process.env.PATH };
  it('does not run the tests of a build that failed', async () => {
    const ran = [];
    assert.equal(await cargoInTurn(words('test -p a'), env, { run: async (args) => { ran.push(args.join(' ')); return 101; } }), 101);
    assert.deepEqual(ran, ['test -p a --no-run']);
  });
  it('gives the outcome of the tests', async () => {
    const codes = [0, 100];
    assert.equal(await cargoInTurn(words('nextest run'), env, { run: async () => codes.shift() }), 100);
  });
  it('builds and runs at once for a caller that has the turn', async () => {
    const ran = [];
    await cargoInTurn(words('test -p a'), { ...env, ATLAS_RUST_TURN_HELD: '1' }, { run: async (args) => { ran.push(args.join(' ')); return 0; } });
    assert.deepEqual(ran, ['test -p a']);
  });
});

describe('a stopped step', { skip: process.platform === 'win32' && 'process groups' }, () => {
  for (const signal of ['SIGINT', 'SIGTERM']) {
    it(`tells cargo once, by ${signal} to the whole group`, async () => {
      const root = mkdtempSync(path.join(tmpdir(), 'cargo-turn-'));
      try {
        const cargo = path.join(root, 'cargo');
        writeFileSync(cargo, `#!${process.execPath}
let told = 0;
process.on('${signal}', () => { told += 1; if (told === 1) setTimeout(() => { console.log('told', told); process.exit(3); }, 400); });
setInterval(() => {}, 1000);
console.log('runs');
`, { mode: 0o755 });
        const step = spawn(process.execPath, [fileURLToPath(new URL('./cargo-turn.mjs', import.meta.url)), 'test'], {
          detached: true, stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, PATH: `${root}:${process.env.PATH}`, ATLAS_RUST_TURN_HELD: '1' },
        });
        let said = '';
        step.stdout.on('data', (chunk) => {
          if (!said) process.kill(-step.pid, signal);
          said += chunk;
        });
        const [code] = await once(step, 'close');
        assert.deepEqual([said, code], ['runs\ntold 1\n', 3]);
      } finally { rmSync(root, { recursive: true, force: true }); }
    });
  }
});

describe('the build folder of a call', () => {
  it('is the one asked for, else the one of the workspace', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'cargo-turn-'));
    try {
      mkdirSync(path.join(root, 'rust/crates/a'), { recursive: true });
      writeFileSync(path.join(root, 'rust/Cargo.lock'), '');
      assert.equal(targetOf(['test', '--manifest-path', 'rust/crates/a/Cargo.toml'], {}, root), path.join(root, 'rust/target'));
      assert.equal(targetOf(['test', '--manifest-path=rust/Cargo.toml'], {}, root), path.join(root, 'rust/target'));
      assert.equal(targetOf(['test'], { CARGO_TARGET_DIR: '/t' }, root), '/t');
      assert.equal(targetOf(['test', '--target-dir', '/u'], { CARGO_TARGET_DIR: '/t' }, root), '/u');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
