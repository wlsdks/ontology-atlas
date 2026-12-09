import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';

import { statementKey } from './settle-batch';
import type { ListBlock } from './unknown-figures';

export type PersonBin = 'forYou' | 'needsRun';

/** The line a bin shows for itself, and whether the last turn wrote it. */
export interface BinFirstRow {
  row: RecordedUnknown;
  fresh: boolean;
}

/**
 * Each person's bin's line, in list order: the first the last turn wrote there (by `statementKey`
 * in `fresh`), else the bin's first. O(rows) over the blocks.
 */
export function binFirstRows(
  blocks: readonly ListBlock[],
  fresh: ReadonlySet<string>,
): Record<PersonBin, BinFirstRow | null> {
  const first: Record<PersonBin, BinFirstRow | null> = { forYou: null, needsRun: null };
  for (const block of blocks) {
    if (block.figure === 'unread') continue;
    const bin = block.figure;
    if (first[bin]?.fresh) continue;
    for (const row of block.rows) {
      const isFresh = fresh.has(statementKey(row));
      if (first[bin] === null || isFresh) first[bin] = { row, fresh: isFresh };
      if (isFresh) break;
    }
  }
  return first;
}
