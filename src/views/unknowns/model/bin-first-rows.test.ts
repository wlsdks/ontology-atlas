import { describe, expect, it } from 'vitest';

import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import { binFirstRows } from './bin-first-rows';
import { statementKey } from './settle-batch';
import { listBlocks } from './unknown-figures';

const row = (slug: string, line: number, state: RecordedUnknown['state']): RecordedUnknown => ({
  slug,
  line,
  statement: `${slug} ${line}`,
  state,
  paths: [],
});

const ROWS = [
  row('capabilities/checkout', 1, 'question'),
  row('capabilities/invoice', 2, 'question'),
  row('capabilities/invoice', 3, 'needsRun'),
  row('capabilities/invoice', 4, 'unread'),
];

describe('binFirstRows', () => {
  it("shows each bin's first line in list order", () => {
    const first = binFirstRows(listBlocks(ROWS), new Set());
    expect(first.forYou).toEqual({ row: ROWS[0], fresh: false });
    expect(first.needsRun).toEqual({ row: ROWS[2], fresh: false });
  });

  it('puts the first line the last turn wrote before the rest', () => {
    const first = binFirstRows(listBlocks(ROWS), new Set([statementKey(ROWS[1]!)]));
    expect(first.forYou).toEqual({ row: ROWS[1], fresh: true });
    expect(first.needsRun).toEqual({ row: ROWS[2], fresh: false });
  });

  it('leaves an empty bin without a line', () => {
    expect(binFirstRows(listBlocks([ROWS[3]!]), new Set())).toEqual({ forYou: null, needsRun: null });
  });
});
