import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, it } from 'node:test';

import { createSilenceCounter, newStepLog, runLogged, runWatched, SILENT_EXIT, silentLimitMs } from './watched-step.mjs';

const MINUTE_MS = 60_000;
const HANG_DETECTOR_MS = 60_000;

function sink() {
  let text = '';
  const stream = new PassThrough();
  stream.on('data', (chunk) => { text += chunk; });
  return { stream, text: () => text };
}

const node = (script) => `'${process.execPath}' -e '${script}'`;

/** Whether the process still works: a killed one is listed as a zombie (`Z`) until the system collects it. */
function processRuns(pid) {
  const state = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' }).stdout.trim();
  return state !== '' && !state.startsWith('Z');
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
  it('with a log prints nothing when it passes, and the cause with the place of the whole output when it fails', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'step-log-test-'));
    try {
      const passed = newStepLog({ folder });
      const quiet = sink();
      assert.equal(await runLogged(node('console.log("1 passed")'), { limitMs: HANG_DETECTOR_MS, log: passed, out: quiet.stream }), 0);
      assert.deepEqual([quiet.text(), existsSync(passed)], ['', false]);

      const failed = newStepLog({ folder });
      const said = sink();
      const script = 'console.log("before"); console.error("error[E0308]: the cause"); process.exitCode = 3';
      assert.equal(await runLogged(node(script), { limitMs: HANG_DETECTOR_MS, log: failed, out: said.stream }), 3);
      assert.equal(said.text(), `error[E0308]: the cause\n[focused-checks] whole output (1 KB): ${failed}\n`);
      assert.match(readFileSync(failed, 'utf8'), /^before$/m);
    } finally { rmSync(folder, { recursive: true, force: true }); }
  });

  it('passes on the exit code and both outputs of a step that ends by itself', async () => {
    const out = sink();
    const error = sink();
    const code = await runWatched(node('console.log("said"); console.error("warned"); process.exitCode = 3'), {
      limitMs: HANG_DETECTOR_MS, out: out.stream, error: error.stream,
    });
    assert.deepEqual([code, out.text(), error.text()], [3, 'said\n', 'warned\n']);
  });

  it('does not wait for a process that left the step\'s group with its output open', async () => {
    const out = sink();
    const command = node('const { pid } = require("node:child_process").spawn("sleep", ["600"], { detached: true, stdio: "inherit" }); console.log(pid); process.exit()');
    const code = await runWatched(command, { limitMs: HANG_DETECTOR_MS, out: out.stream, error: sink().stream });
    process.kill(Number(out.text()), 'SIGKILL');
    assert.equal(code, 0);
  });

  it('fails a step that passed and left a program, names it and ends it', async () => {
    const error = sink();
    const code = await runWatched('sleep 62 & exit 0', { limitMs: 5 * MINUTE_MS, timeToEndMs: 100, out: sink().stream, error: error.stream });
    assert.equal(code, 1);
    const pid = Number(/^ {2}(\d+): sleep 62$/m.exec(error.text())[1]);
    assert.equal(processRuns(pid), false);
    assert.equal(await runWatched('sleep 0.2 & exit 0', { limitMs: 5 * MINUTE_MS, out: sink().stream, error: error.stream }), 0, 'one that ends by itself in time');
  });

  it('ends a silent step with every process it started, in other groups and past an ignored interrupt, and names the one it waited for', async (t) => {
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
    const started = readFileSync(pids, 'utf8').split(' ').map(Number);
    const [ended, waiting] = error.text().split('[focused-checks] it was waiting for:\n');
    assert.equal(ended, `[focused-checks] ended after 5 min without output, with every process it started: ${command}\n`);
    // Only the innermost process is named: the one the others wait for.
    assert.match(waiting, new RegExp(`^  ${started[1]} \\(processor [\\d:.]+\\): .*setInterval.*\\n$`));
    assert.deepEqual(started.filter(processRuns), []);
  });
});

describe('the kept logs', () => {
  it('lose those older than three days when a run names its first', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'step-log-test-'));
    const module = path.resolve(import.meta.dirname, 'watched-step.mjs');
    try {
      for (const [name, days] of [['old.log', 4], ['new.log', 2]]) {
        const at = new Date(Date.now() - days * 24 * 60 * MINUTE_MS);
        writeFileSync(path.join(folder, name), '');
        utimesSync(path.join(folder, name), at, at);
      }
      const asked = spawnSync(process.execPath, ['--input-type=module', '-e', `import { newStepLog } from ${JSON.stringify(module)}; newStepLog({ folder: ${JSON.stringify(folder)} });`]);
      assert.equal(asked.status, 0, String(asked.stderr));
      assert.deepEqual(readdirSync(folder), ['new.log']);
    } finally { rmSync(folder, { recursive: true, force: true }); }
  });
});
