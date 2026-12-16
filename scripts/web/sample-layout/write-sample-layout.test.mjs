import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { formatSampleLayoutFile, isSampleLayoutStale, planSampleLayout } from './write-sample-layout.mjs';

/** The modules `planSampleLayout` reads, holding a sample whose graph is `graph`. */
function modulesHolding(sample, graph) {
  return {
    docsVault: { bundledSamples: { load: async () => sample }, deriveOntologyFromVault: () => ({}) },
    graph: { buildSampleMapGraph: () => graph },
  };
}

describe('planning the /sample positions', () => {
  it('refuses a sample with no concept, which would draw an empty map', async () => {
    await assert.rejects(planSampleLayout(modulesHolding({ manifest: {} }, { nodes: [], edges: [] }), 'en'), /holds no concept/);
  });

  it('refuses a sample that did not load, naming the command that builds it', async () => {
    await assert.rejects(planSampleLayout(modulesHolding(null, null), 'ko'), /pnpm docs-vault:build/);
  });
});

describe('whether a positions file is stale', () => {
  const folder = 'src/views/sample-map/lib/layout';

  it('is stale when missing, unreadable or written from other inputs, and fresh when the inputs agree', () => {
    const root = mkdtempSync(join(tmpdir(), 'sample-layout-'));
    try {
      const plan = { locale: 'en', inputs: 'abc' };
      assert.equal(isSampleLayoutStale(plan, root), true);
      mkdirSync(join(root, folder), { recursive: true });
      writeFileSync(join(root, folder, 'storefront.en.json'), '{"inputs":');
      assert.equal(isSampleLayoutStale(plan, root), true);
      writeFileSync(join(root, folder, 'storefront.en.json'), JSON.stringify({ inputs: 'abd' }));
      assert.equal(isSampleLayoutStale(plan, root), true);
      writeFileSync(join(root, folder, 'storefront.en.json'), JSON.stringify({ inputs: 'abc' }));
      assert.equal(isSampleLayoutStale(plan, root), false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('the written file', () => {
  it('reads back as the answers it was written from, one line per position and per cluster', () => {
    const answer = {
      compactTitles: false,
      fittedAt: null,
      extent: { minX: -1, minY: -2, maxX: 3, maxY: 4.5 },
      orphanIds: ['capability:loose'],
      positions: [['domain:orders', 0.1, -2], ['capability:cart', 3, 4]],
      clusters: [{ domainId: 'domain:orders', footprint: 2, items: [{ id: null, x: 1, y: 1, elementIds: ['element:line'] }] }],
    };
    const file = { format: 1, inputs: 'abc', model: '0123456789abcdef', frames: { '1512x982': answer, '390x844': answer } };
    const text = formatSampleLayoutFile(file);
    assert.deepEqual(JSON.parse(text), file);
    assert.ok(text.includes('\n["capability:cart",3,4]'));
    assert.ok(text.endsWith('\n'));
  });
});
