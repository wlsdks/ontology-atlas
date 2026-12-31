import type { WorktreeCounted } from '@/shared/contract/work-status';

import type { CleanUpRow, CleanUpRows } from './clean-up-rows';
import { heldOf } from './clean-up-sizes';

const inOnePart = (bytes: number) => ({ cacheBytes: 0, stayingCacheBytes: 0, nodeModulesBytes: 0, restBytes: bytes });

/**
 * The rows before both the sizes and the plan are known: every worktree stands as one that stays, its bar in one
 * ink and as long as it was counted so far. A row has an amount once it grows no more, and no reason without the plan.
 */
export function waitingRowsOf({ merged, cache, kept, readingId }: CleanUpRows, { counted, isPlanTold }: { counted: readonly WorktreeCounted[]; isPlanTold: boolean }): CleanUpRows {
  const countedById = new Map(counted.map((each) => [each.worktreeId, each]));
  const sizeOf = (row: CleanUpRow): Pick<CleanUpRow, 'bytes' | 'parts'> => {
    if (row.parts !== null) return { bytes: heldOf(row.parts), parts: inOnePart(heldOf(row.parts)) };
    const soFar = countedById.get(row.id);
    if (row.bytes !== undefined || soFar === undefined) return { bytes: row.bytes, parts: null };
    return { bytes: soFar.isWhole ? soFar.heldBytes : undefined, parts: inOnePart(soFar.heldBytes) };
  };
  const waiting = (row: CleanUpRow): CleanUpRow => ({ ...row, ...sizeOf(row), line: isPlanTold ? row.line : null });
  return { merged: [], branches: [], cache: [], kept: [...merged, ...cache, ...kept].map(waiting), others: [], readingId };
}
