import { describe, expect, it } from 'vitest';

import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import type { DomainEntry } from './concept-domains';
import { CLUSTER_DOTS, NAMED_CLUSTERS_MAX, namesClusters, ROW_DOTS, unknownsField } from './unknowns-field';

const row = (slug: string, line: number, state: RecordedUnknown['state'] = 'unread'): RecordedUnknown =>
  ({ slug, line, statement: `${slug}:${line}`, state, paths: [] });
const entry = (name: string): DomainEntry => ({ id: `domain:${name}`, slug: `domains/${name}`, title: name });

describe('unknownsField', () => {
  const shop = entry('shop');
  const billing = entry('billing');
  const domains = {
    order: [shop, entry('empty'), billing],
    domainOf: new Map([
      ['capabilities/cart', shop],
      ['capabilities/checkout', shop],
      ['capabilities/invoice', billing],
    ]),
  };

  it('draws a row per domain in domain order, the concepts no domain holds last, and only Not read yet lines', () => {
    const field = unknownsField([
      row('capabilities/loose', 3),
      row('capabilities/checkout', 1),
      row('capabilities/invoice', 4),
      row('capabilities/cart', 2),
      row('capabilities/checkout', 5),
      row('capabilities/cart', 6, 'question'),
      row('capabilities/invoice', 7, 'needsRun'),
    ], domains);
    expect(field.map((domainRow) => [domainRow.domain?.id ?? null, domainRow.lines, domainRow.moreLines])).toEqual([
      ['domain:shop', 3, 0],
      ['domain:billing', 1, 0],
      [null, 1, 0],
    ]);
    // Concepts in the order their first line is read, each concept's lines together.
    expect(field[0]!.clusters.map((cluster) => [cluster.slug, cluster.rows.map((line) => line.line), cluster.shown])).toEqual([
      ['capabilities/checkout', [1, 5], 2],
      ['capabilities/cart', [2], 1],
    ]);
  });

  it('has no rows when nothing is unread', () => {
    expect(unknownsField([row('capabilities/cart', 1, 'question')], domains)).toEqual([]);
  });

  it('draws a bounded field for thousands of lines: a cluster caps its dots, a row its clusters', () => {
    const rows: RecordedUnknown[] = [];
    for (let concept = 0; concept < 100; concept += 1) {
      for (let line = 0; line < 50; line += 1) rows.push(row(`capabilities/c${String(concept).padStart(3, '0')}`, line));
    }
    const [loose] = unknownsField(rows, domains);
    expect(loose!.lines).toBe(5000);
    expect(loose!.clusters.every((cluster) => cluster.shown <= CLUSTER_DOTS)).toBe(true);
    const drawn = loose!.clusters.reduce((sum, cluster) => sum + cluster.shown, 0);
    expect(drawn).toBe(ROW_DOTS);
    const counted = loose!.clusters.reduce((sum, cluster) => sum + cluster.rows.length, 0);
    expect(counted + loose!.moreLines).toBe(5000);
  });

  it('names its concepts only while few enough share the field', () => {
    const concepts = (count: number) => Array.from({ length: count }, (_, n) => row(`capabilities/c${n}`, 1));
    const empty = { order: [], domainOf: new Map() };
    expect(namesClusters(unknownsField(concepts(NAMED_CLUSTERS_MAX), empty))).toBe(true);
    expect(namesClusters(unknownsField(concepts(NAMED_CLUSTERS_MAX + 1), empty))).toBe(false);
  });
});
