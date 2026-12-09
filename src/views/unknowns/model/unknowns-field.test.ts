import { describe, expect, it } from 'vitest';

import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import { unknownsField } from './unknowns-field';

const row = (slug: string, line: number, state: RecordedUnknown['state'] = 'unread'): RecordedUnknown =>
  ({ slug, line, statement: `${slug}:${line}`, state, paths: [] });

describe('unknownsField', () => {
  const domains = {
    order: ['domains/shop', 'domains/empty', 'domains/billing'],
    domainOf: new Map([
      ['capabilities/cart', 'domains/shop'],
      ['capabilities/checkout', 'domains/shop'],
      ['capabilities/invoice', 'domains/billing'],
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
    expect(field.map((domainRow) => [domainRow.domain, domainRow.lines])).toEqual([
      ['domains/shop', 3],
      ['domains/billing', 1],
      [null, 1],
    ]);
    // Concepts in the order their first line is read, each concept's lines together.
    expect(field[0]!.clusters.map((cluster) => [cluster.slug, cluster.rows.map((line) => line.line)])).toEqual([
      ['capabilities/checkout', [1, 5]],
      ['capabilities/cart', [2]],
    ]);
  });

  it('has no rows when nothing is unread', () => {
    expect(unknownsField([row('capabilities/cart', 1, 'question')], domains)).toEqual([]);
  });
});
