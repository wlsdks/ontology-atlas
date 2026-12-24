import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { measureLines, mergeDurations } from './refresh-vitest-durations.mjs';
import { assignShards, specKey, startingLoads } from './vitest-shard-sequencer.mjs';
import { DURATIONS } from './vitest-weights.mjs';

const entries = (weights) => Object.entries(weights).map(([key, seconds]) => ({ key, seconds }));

test('every file lands on exactly one shard, whatever order the shards see it in', () => {
  const weights = { 'jsdom:a': 9, 'jsdom:b': 7, 'jsdom:c': 5, 'jsdom:d': 3, 'jsdom:e': 1, 'contract-node:f': 1 };
  const forward = assignShards(entries(weights), 3);
  const backward = assignShards(entries(weights).reverse(), 3);
  assert.deepEqual(forward, backward, 'shards computed from differently ordered lists disagree');
  assert.deepEqual(forward.flat().sort(), Object.keys(weights).sort());
});

test('shards balance by seconds, where equal file counts would not', () => {
  const weights = { 'jsdom:heavy': 30, ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`jsdom:light-${i}`, 5])) };
  const shards = assignShards(entries(weights), 3);
  const loads = shards.map((keys) => keys.reduce((sum, key) => sum + weights[key], 0));
  // Three files a shard would give one runner the heavy file and two light ones, 40 s; the
  // heavy file alone is the floor.
  assert.deepEqual(loads, [30, 20, 20]);
  assert.deepEqual(shards[0], ['jsdom:heavy']);
});

test('an unmeasured file weighs the median, and an empty sweep yields empty shards', () => {
  const shards = assignShards([{ key: 'jsdom:new' }, { key: 'jsdom:a', seconds: 4 }, { key: 'jsdom:b', seconds: 4 }], 2);
  assert.deepEqual(shards.flat().sort(), ['jsdom:a', 'jsdom:b', 'jsdom:new']);
  assert.deepEqual(assignShards([], 3), [[], [], []]);
});

test('a shard whose machine has other work gets fewer tests, and never none', () => {
  const ten = entries(Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`jsdom:${i}`, 1])));
  assert.deepEqual(assignShards(ten, 2, [4, 0]).map((keys) => keys.length), [3, 7]);
  assert.deepEqual(assignShards(ten, 3, [99, 0, 0]).map((keys) => keys.length), [1, 4, 5]);
});

test('the sweeps of one lane count the other work of their machine once between them', () => {
  const given = JSON.stringify({ tests: 10, loads: [20, 0] });
  const [first, second] = [entries({ 'jsdom:a': 6, 'jsdom:new': undefined }), entries({ 'contract-node:b': 4 })].map((sweep) => startingLoads(sweep, given));
  assert.deepEqual([first, second], [[12, 0], [8, 0]]);
  assert.deepEqual(startingLoads(entries({ 'jsdom:a': 6 }), ''), [], 'a run that no plan split has no load');
});

test('keys name the Vitest project and the repository-relative path', () => {
  assert.equal(specKey('jsdom', '/repo', '/repo/src/a.test.ts'), 'jsdom:src/a.test.ts');
});

test('timing lines fold into weights, keeping the slower of two runs and dropping removed files', () => {
  const measured = measureLines('{"key":"jsdom:a","ms":1200}\nnot json\n{"key":"jsdom:a","ms":3000}\n{"key":"x","ms":-1}\n');
  assert.deepEqual([...measured], [['jsdom:a', 3]]);
  const merged = mergeDurations({ files: { 'jsdom:gone': 2, 'jsdom:b': 1 } }, measured, (key) => key !== 'jsdom:gone');
  assert.deepEqual(merged, { version: 1, files: { 'jsdom:a': 3, 'jsdom:b': 1 } });
});

test('a file that moved project keeps only its new key, from history and from older timing lines', () => {
  const live = new Set(['unit-node:a', 'jsdom:b']);
  const measured = measureLines('{"key":"jsdom:a","ms":4000}\n{"key":"unit-node:a","ms":300}\n');
  const merged = mergeDurations({ files: { 'jsdom:a': 4, 'jsdom:b': 1 } }, measured, (key) => live.has(key));
  assert.deepEqual(merged, { version: 1, files: { 'jsdom:b': 1, 'unit-node:a': 0.3 } });
});

test('the committed weights cover the sweep they balance', () => {
  const { files } = JSON.parse(readFileSync(DURATIONS, 'utf8'));
  const keys = Object.keys(files);
  assert.ok(keys.length > 1000, `only ${keys.length} files are weighed`);
  assert.ok(keys.every((key) => /^(?:jsdom|jsdom-forks|unit-node|unit-node-isolated|contract-node|contract-node-isolated):/.test(key)), 'a weight names an unknown project');
  assert.ok(keys.filter((key) => key.startsWith('unit-node')).every((key) => /^unit-node(?:-isolated)?:src\/.+\.test\.ts$/.test(key)),
    'only `src` `.ts` tests run without a DOM');
  const paths = keys.map((key) => key.slice(key.indexOf(':') + 1));
  assert.equal(new Set(paths).size, paths.length, 'a file is weighed under one project only');
  assert.ok(!keys.some((key) => key.startsWith('perf:')), 'the measurement project never rides a shard');
});
