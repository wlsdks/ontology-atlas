import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { runSession } from '../../scripts/mcp/differential/rpc-session.mjs';

const folder = mkdtempSync(path.join(os.tmpdir(), 'oatlas-session-'));
test.after(() => rmSync(folder, { recursive: true, force: true }));

function askAndCloseInput(name, source) {
  const program = path.join(folder, name);
  writeFileSync(program, source);
  return runSession({
    server: { command: process.execPath, args: [program] },
    env: process.env,
    cwd: folder,
    vaultPath: folder,
    elicit: 'none',
    steps: [{ id: 1, method: 'ask', noWait: true, settleMs: 0 }, { $: 'close-stdin' }, { $: 'await', id: 1 }],
  });
}

test('an answer read after the server is gone is still its answer', async () => {
  const answer = '{"jsonrpc":"2.0","id":1,"result":{}}';
  const late = `setTimeout(() => console.log(${JSON.stringify(answer)}), 300)`;
  const run = await askAndCloseInput('answers-late.mjs', `
    import { spawn } from 'node:child_process';
    spawn(process.execPath, ['-e', ${JSON.stringify(late)}], { stdio: ['ignore', 'inherit', 'ignore'], detached: true })
      .on('spawn', () => process.exit(0));
  `);
  assert.equal(run.answers.at(-1).response, answer);
  assert.deepEqual(run.serverMessages, []);
});

test('a server that goes without an answer is told at once, not at the limit of the step', async () => {
  const asked = performance.now();
  const run = await askAndCloseInput('never-answers.mjs', 'process.exit(0);');
  assert.equal(run.answers.at(-1).response, null);
  assert.ok(performance.now() - asked < 30_000);
});
