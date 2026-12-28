import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { readWorkYear } from '@/shared/lib/work-year/tauri-work-year';

import { createWorkYearReads, type YearShown } from './work-year-reads';

const reads = createWorkYearReads(readWorkYear, Date.now);

export function useWorkYear(vaultPath: string): YearShown & { readAgain: () => void } {
  const shown = useSyncExternalStore(reads.subscribe, () => reads.of(vaultPath));
  useEffect(() => void reads.readUnlessFresh(vaultPath), [vaultPath]);
  const readAgain = useCallback(() => void reads.readAgain(vaultPath), [vaultPath]);
  return { ...shown, readAgain };
}
