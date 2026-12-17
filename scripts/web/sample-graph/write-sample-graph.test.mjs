import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { SAMPLE_GRAPH_LOCALES, staleSampleGraphs, writeSampleGraphs } from './write-sample-graph.mjs';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const FOLDER = 'src/views/sample-map/lib/graph';
const GRAPH = { concepts: [{ id: 'domain:order', name: 'Orders' }, { id: 'capability:cart', name: 'Cart' }], relations: [[0, 1, 'contains']] };
const answered = () => JSON.stringify(GRAPH);

let root = '';
const put = (file, text) => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'sample-graph-'));
  for (const source of ['src-tauri/crates/map-model/src/sample.rs', 'src-tauri/crates/site-data/src/graph.rs']) cpSync(join(ROOT, source), join(root, source));
  put('samples/storefront/domains/order.md', '---\nkind: domain\n---\n');
  put('samples/storefront.ko/domains/order.md', '---\nkind: domain\n---\n');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('writing the /sample graph files', () => {
  it('writes one line per concept and relation, read in each language with its own notes where it has some', () => {
    const asked = [];
    writeSampleGraphs({ root, ask: (_root, args) => (asked.push(args), answered()) });

    assert.deepEqual(asked.map((args) => args.slice(4)), [['en'], ['ko', '--translation', 'samples/storefront.ko'], ['ja'], ['zh']]);
    const text = readFileSync(join(root, FOLDER, 'storefront.en.json'), 'utf8');
    const { inputs: _inputs, ...graph } = JSON.parse(text);
    assert.deepEqual(graph, GRAPH);
    assert.ok(text.includes('\n{"id":"capability:cart","name":"Cart"}\n') && text.includes('\n[0,1,"contains"]\n'));
    assert.deepEqual(staleSampleGraphs(root), []);
  });

  it('writes no file when the sample is refused, as one without a concept is', () => {
    const refuse = (_root, args) => {
      if (args.includes('zh')) throw new Error('samples/storefront holds no concept, so /sample would draw an empty map');
      return answered();
    };
    assert.throws(() => writeSampleGraphs({ root, ask: refuse }), /holds no concept/);
    assert.equal(existsSync(join(root, FOLDER)), false);
  });
});

describe('whether a graph file is stale', () => {
  it('is stale when missing, unreadable, or written before a note it read changed', () => {
    assert.deepEqual(staleSampleGraphs(root), SAMPLE_GRAPH_LOCALES);
    writeSampleGraphs({ root, ask: answered });
    put(`${FOLDER}/storefront.ja.json`, '{"inputs":');
    assert.deepEqual(staleSampleGraphs(root), ['ja']);
    put('samples/storefront.ko/domains/order.md', '---\nkind: domain\ntitle: Order\n---\n');
    assert.deepEqual(staleSampleGraphs(root), ['ko', 'ja']);
    put('samples/storefront/domains/cart.md', '---\nkind: domain\n---\n');
    assert.deepEqual(staleSampleGraphs(root), SAMPLE_GRAPH_LOCALES);
  });

  it('reads a checkout with Windows line ends as the same sample', () => {
    writeSampleGraphs({ root, ask: answered });
    put('samples/storefront/domains/order.md', '---\r\nkind: domain\r\n---\r\n');
    assert.deepEqual(staleSampleGraphs(root), []);
  });
});
