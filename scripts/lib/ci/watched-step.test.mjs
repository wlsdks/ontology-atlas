import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, it } from 'node:test';

import { createSilenceCounter, runWatched, SILENT_EXIT, silentLimitMs } from './watched-step.mjs';

const MINUTE_MS = 60_000;
const HANG_DETECTOR_MS = 60_000;

function sink() {
  let text = '';
  const stream = new PassThrough();
  stream.on('data', (chunk) => { text += chunk; });
  return { stream, text: () => text };
}

const node = (script) => `'${process.execPath}' -e '${script}'`;

function processRuns(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe('silence limit', () => {
  it('gives every step five minutes, and a release build, alone or in a chain, fifteen', () => {
    assert.equal(silentLimitMs('pnpm exec vitest run src/a.test.ts'), 5 * MINUTE_MS);
    assert.equal(silentLimitMs('pnpm mcp:differential:build && pnpm mcp:differential'), 5 * MINUTE_MS);
    assert.equal(silentLimitMs('pnpm mcp:build-binary && cargo clippy --workspace'), 15 * MINUTE_MS);
    assert.equal(silentLimitMs('cargo build --release -p mcp-server && pnpm mcp:program-size:check'), 15 * MINUTE_MS);
    assert.equal(silentLimitMs('node scripts/packaging/build-site-data.mjs'), 15 * MINUTE_MS);
  });

  it('is reached once after thirty silent ticks, counted again from any output', () => {
    const silence = createSilenceCounter();
    const ticks = (count) => Array.from({ length: count }, () => silence.tick()).filter(Boolean).length;
    assert.equal(ticks(29), 0);
    silence.heard();
    assert.equal(ticks(29), 0);
    assert.equal(ticks(1), 1);
    assert.equal(ticks(60), 0);
  });
});

describe('a watched step', { skip: process.platform === 'win32' && 'the runner does not watch steps on Windows' }, () => {
  it('passes on the exit code and both outputs of a step that ends by itself', async () => {
    const out = sink();
    const error = sink();
    const code = await runWatched(node('console.log("said"); console.error("warned"); process.exitCode = 3'), {
      limitMs: HANG_DETECTOR_MS, out: out.stream, error: error.stream,
    });
    assert.deepEqual([code, out.text(), error.text()], [3, 'said\n', 'warned\n']);
  });

  it('does not wait for a process the step left running with its output open', async () => {
    const out = sink();
    const code = await runWatched('sleep 600 & echo $!', { limitMs: HANG_DETECTOR_MS, out: out.stream, error: sink().stream });
    process.kill(Number(out.text()), 'SIGKILL');
    assert.equal(code, 0);
  });

  it('ends a silent step with every process it started, in other groups and past an ignored interrupt', async (t) => {
    const folder = mkdtempSync(path.join(tmpdir(), 'atlas-watched-'));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    const pids = path.join(folder, 'pids');
    const deaf = 'process.on("SIGINT", () => {}); setInterval(() => {}, 1000);';
    const script = `${deaf}
      const child = require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(deaf)}], { detached: true, stdio: "ignore" });
      require("node:fs").writeFileSync(${JSON.stringify(pids)}, process.pid + " " + child.pid);
      console.log("started");`;
    t.mock.timers.enable({ apis: ['setInterval'] });
    const out = sink();
    const error = sink();
    out.stream.once('data', () => setImmediate(() => t.mock.timers.tick(5 * MINUTE_MS)));
    const command = node(script);
    const code = await runWatched(command, { limitMs: 5 * MINUTE_MS, graceMs: 100, out: out.stream, error: error.stream });
    assert.equal(code, SILENT_EXIT);
    assert.equal(out.text(), 'started\n');
    assert.equal(error.text(), `[focused-checks] ended after 5 min without output, with every process it started: ${command}\n`);
    assert.deepEqual(readFileSync(pids, 'utf8').split(' ').map(Number).filter(processRuns), []);
  });
});
