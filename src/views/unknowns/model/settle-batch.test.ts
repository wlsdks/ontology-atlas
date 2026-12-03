import { describe, expect, it } from 'vitest';

import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import { SETTLE_BATCH_LIMIT, settleBatch } from './settle-batch';

const row = (slug: string, line: number, state: RecordedUnknown['state'] = 'unread'): RecordedUnknown =>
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
});
