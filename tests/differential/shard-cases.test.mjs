import assert from 'node:assert/strict';
import test from 'node:test';

import { shardCases } from '../../scripts/mcp/differential/corpus.mjs';

test('the shards of a corpus hold every case exactly once', () => {
  const cases = Array.from({ length: 11 }, (_, at) => ({ family: `f${at % 3}`, name: `c${at}` }));
  const shards = [1, 2, 3].map((index) => shardCases(cases, `${index}/3`));
  assert.deepEqual(shards.flat().map((c) => c.name).sort(), cases.map((c) => c.name).sort());
  assert.deepEqual(shards.map((shard) => shard.length), [4, 4, 3]);
  assert.deepEqual(shardCases(cases, '1/1'), cases);
});

test('a shard that names no part of the corpus is refused', () => {
  for (const shard of ['0/2', '3/2', '1', 'a/b', '', undefined]) assert.throws(() => shardCases([], shard), /--shard/);
});
