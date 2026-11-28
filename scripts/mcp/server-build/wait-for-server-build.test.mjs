// The decision is tested against the launcher's own marker: a live process id means a build is
// running, a missing file or a dead id means none is.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { BUILD_MARKER } from '../../../mcp/src/index.js';
import { waitForServerBuild } from './wait-for-server-build.mjs';

function checkoutWith(t, marker) {
  const root = mkdtempSync(path.join(tmpdir(), 'atlas-wait-build-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const binaries = path.join(root, 'src-tauri', 'binaries');
  mkdirSync(binaries, { recursive: true });
  const file = path.join(binaries, BUILD_MARKER);
  if (marker) writeFileSync(file, JSON.stringify({ pid: process.pid, log: 'build.log' }));
  return { root, file };
}

test('does not wait when no build is running', async (t) => {
  const { root } = checkoutWith(t, false);
  const said = [];
  const result = await waitForServerBuild(root, { say: (line) => said.push(line), wait: () => assert.fail('waited') });
  assert.equal(result, 'none');
  assert.deepEqual(said, []);
});

test('waits for a running build and returns once its marker is gone', async (t) => {
  const { root, file } = checkoutWith(t, true);
  const said = [];
  let polls = 0;
  const result = await waitForServerBuild(root, {
    say: (line) => said.push(line),
    wait: async () => {
      polls += 1;
      if (polls === 3) rmSync(file);
    },
  });
  assert.equal(result, 'finished');
  assert.equal(polls, 3);
  assert.match(said.join('\n'), /waiting for it to finish.*build\.log/u);
});

test('gives up at the limit and says the build is still running', async (t) => {
  const { root } = checkoutWith(t, true);
  const said = [];
  const result = await waitForServerBuild(root, { limitMs: 3000, pollMs: 1000, say: (line) => said.push(line), wait: async () => {} });
  assert.equal(result, 'timed out');
  assert.match(said.at(-1), /still running/u);
});
