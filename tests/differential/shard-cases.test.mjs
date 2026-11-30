import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';

import { fileSystemCases, loadCorpus, shardCases } from '../../scripts/mcp/differential/corpus.mjs';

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

const request = (argumentsSent) => ({ family: 'survey', name: 'x', header: { vault: 'storefront' }, steps: [{ id: 1, method: 'tools/call', params: { name: 't', arguments: argumentsSent } }] });

test('a case that sends a path Windows reads its own way runs on Windows, a plain slug does not', () => {
  for (const sent of ['../.env', 'a/../../etc/hosts', '/etc/hosts', '\\server\\share', 'C:/Windows/win.ini', 'src\\order\\placement.ts']) {
    assert.equal(fileSystemCases([request({ deep: [{ path: sent }] })], new Set()).length, 1, sent);
  }
  for (const sent of ['capabilities/normal', '$VAULT/notes.md', 'a..b', 'src/order/placement.ts']) {
    assert.equal(fileSystemCases([request({ path: sent })], new Set()).length, 0, sent);
  }
});

test('the Windows selection holds the corpus cases that send hostile paths', () => {
  const corpus = loadCorpus(path.resolve(import.meta.dirname, '..', '..'));
  const selected = new Set(fileSystemCases(corpus, new Set()).map((c) => `${c.family}/${c.name}`));
  for (const name of [
    'safety/scan-roots-with-a-separate-repository',
    'library/absorb-document',
    'library/wiki-validation',
    'survey/analyze-repo-structure-miniature',
    'imports/infer-imports-review-and-focus-pages',
    'safety/confined-source-reads-on',
    'evidence/read-source-miniature-repo',
  ]) assert.ok(selected.has(name), name);
});
