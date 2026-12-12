import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCommand } from './build-command.mjs';

const withLockf = { lockf: () => true };

test('a caller holding a heavy slot builds at once instead of waiting for its own slot', () => {
  const held = buildCommand({ ATLAS_HEAVY_LOCK_HELD: '1' }, withLockf);
  assert.equal(held.locked, false);
  assert.equal(held.command, 'pnpm');
  assert.deepEqual(held.args, ['mcp:build-binary']);
});

test('CI builds at once, and so does a system without lockf', () => {
  assert.equal(buildCommand({ CI: 'true' }, withLockf).locked, false);
  assert.equal(buildCommand({}, { lockf: () => false }).command, 'pnpm');
});

test('otherwise the build runs in a heavy slot under its script name, never with arguments', () => {
  const plain = buildCommand({}, withLockf);
  assert.equal(plain.locked, true);
  assert.equal(plain.command, process.execPath);
  assert.match(plain.args[0], /scripts\/lib\/heavy-slots\.mjs$/);
  assert.deepEqual(plain.args.slice(1), ['run', '--name', 'mcp:build-binary', '--', 'pnpm mcp:build-binary']);
});
