import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCommand } from './build-command.mjs';

test('a caller holding the heavy-job lock builds at once instead of waiting for its own lock', () => {
  const held = buildCommand({ ATLAS_HEAVY_LOCK_HELD: '1' });
  assert.equal(held.locked, false);
  assert.equal(held.command, 'pnpm');
  assert.deepEqual(held.args, ['mcp:build-binary']);
});

test('without the marker the build waits for the lock wherever lockf exists', { skip: process.platform === 'win32' }, () => {
  const plain = buildCommand({});
  if (plain.command !== 'lockf') return; // a system without lockf builds at once
  assert.equal(plain.locked, true);
  assert.ok(plain.args.includes('/tmp/atlas-heavy.lock'));
});
