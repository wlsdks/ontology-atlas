import { useRowWords, type CleanupState } from '@/widgets/work-monitor';

import type { CleanUpBranch, CleanUpRow } from '../../model/clean-up-rows';
import type { CleanUpRun } from '../../model/clean-up-run';
import { cacheStanding, fetchedLine, mergedStanding, type RowStanding } from '../../model/clean-up-turns';
import type { RowNow } from './RowState';

const TOLD_AT_LENGTH: ReadonlySet<RowStanding['says']> = new Set(['failed', 'refused', 'branchLeft', 'putBack']);

/** How each row the press takes stands, for the list and for the card of the press alike. `cleanup` is the removal of `run`. */
export function useRowNow(run: CleanUpRun | null, cleanup: CleanupState | null) {
  const wordsOf = useRowWords();
  const mergedNow = (row: Pick<CleanUpRow, 'planKey' | 'bytes' | 'line'>): RowNow => {
    const standing = mergedStanding(row, cleanup);
    const found = cleanup?.rows.find(({ item }) => item.key === row.planKey);
    const isTold = standing.says !== null && TOLD_AT_LENGTH.has(standing.says);
    return { standing, line: standing.says === 'refused' ? fetchedLine(row, cleanup) : row.line, detail: found && isTold ? wordsOf(found).text : undefined };
  };
  const cacheNow = (row: CleanUpRow): RowNow => {
    const standing = cacheStanding(row, run?.turns.get(row.id));
    return { standing, line: standing.says === 'refused' ? { kind: 'word', word: 'inUse', reason: null } : row.line };
  };
  const branchNow = ({ planKey }: CleanUpBranch): RowNow => mergedNow({ planKey, bytes: 0, line: { kind: 'inBase' } });
  return { mergedNow, cacheNow, branchNow };
}

export const isAtWork = ({ says }: RowStanding): boolean => says === 'removing' || says === 'clearing' || says === 'puttingBack';
