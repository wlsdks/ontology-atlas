import { describe, expect, it } from 'vitest';

import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import { SETTLE_BATCH_LIMIT, settleBatch, statementKey } from './settle-batch';
import { sentRowsUnchanged } from './turn-difference';

const row = (slug: string, line: number | null, state: RecordedUnknown['state'] = 'unread'): RecordedUnknown =>
  ({ slug, line, state, statement: `${slug}:${line}`, paths: [] });

describe('settleBatch', () => {
  it('takes only Not read yet rows, the selected concept first, then the list order', () => {
    const rows = [row('a', 1), row('a', 2, 'question'), row('b', 1), row('c', 1, 'needsRun'), row('c', 2), row('c', 3)];
    expect(settleBatch(rows, 'c').map((r) => r.statement)).toEqual(['c:2', 'c:3', 'a:1', 'b:1']);
    expect(settleBatch(rows, null).map((r) => r.statement)).toEqual(['a:1', 'b:1', 'c:2', 'c:3']);
  });

  it('never takes more than twelve', () => {
    const rows = Array.from({ length: 30 }, (_, i) => row(`s${String(i).padStart(2, '0')}`, 1));
    const batch = settleBatch(rows, 's20');
    expect(batch).toHaveLength(SETTLE_BATCH_LIMIT);
    expect(batch[0]!.slug).toBe('s20');
    expect(batch[1]!.slug).toBe('s00');
  });

  it('never takes a row of a document a person reserved', () => {
    const rows = [row('a', null, 'raised'), row('a', 3), row('b', 1)];
    expect(settleBatch(rows, 'a').map((r) => r.statement)).toEqual(['b:1']);
  });

  it('takes the next rows after a turn that changed nothing, the unchanged ones last', () => {
    const rows = Array.from({ length: 14 }, (_, i) => row(`s${String(i).padStart(2, '0')}`, 1));
    const first = settleBatch(rows, null);
    const unchanged = new Set(sentRowsUnchanged(first, rows).map(statementKey));
    expect(unchanged.size).toBe(SETTLE_BATCH_LIMIT);
    const second = settleBatch(rows, null, unchanged);
    expect(second.slice(0, 2).map((r) => r.slug)).toEqual(['s12', 's13']);
    expect(second.slice(2).map((r) => r.slug)).toEqual(first.slice(0, 10).map((r) => r.slug));
  });
});
