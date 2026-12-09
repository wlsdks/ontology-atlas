import { describe, expect, it } from 'vitest';

import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import { dotCounts, dotState } from './field-dots';
import { statementKey } from './settle-batch';
import { unknownKey } from './unknown-figures';

const row = (line: number, state: RecordedUnknown['state'] = 'unread'): RecordedUnknown =>
  ({ slug: 'capabilities/invoice', line, statement: `Line ${line}.`, state, paths: [] });

describe('field dots', () => {
  const rows = [row(1), row(2), row(3), row(4), row(5, 'question')];
  const dots = {
    batch: new Set([unknownKey(rows[0]!), unknownKey(rows[1]!)]),
    flying: new Set([unknownKey(rows[1]!)]),
    aside: new Set([statementKey(rows[2]!)]),
  };

  it('reads in flight before the batch, and set aside before waiting', () => {
    expect(rows.slice(0, 4).map((line) => dotState(line, dots))).toEqual(['batch', 'flying', 'aside', 'waiting']);
  });

  it('counts every Not read yet line once, and no other line', () => {
    expect(dotCounts(rows, dots)).toEqual({ batch: 1, flying: 1, aside: 1, waiting: 1 });
  });

  it('counts the batch as waiting while the batch is not shown', () => {
    expect(dotCounts(rows, { ...dots, batch: null, flying: new Set() })).toEqual({ batch: 0, flying: 0, aside: 1, waiting: 3 });
  });
});
