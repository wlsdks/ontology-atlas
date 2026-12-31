import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { readWorkYear, readWorkYearSoFar } from '@/shared/lib/work-year/tauri-work-year';

import { localToday } from './local-today';
import { createWorkYearReads, type YearShown } from './work-year-reads';

const reads = createWorkYearReads(readWorkYear, readWorkYearSoFar, Date.now, localToday);

export function useWorkYear(vaultPath: string): YearShown & { readAgain: () => Promise<YearShown> } {
  const shown = useSyncExternalStore(reads.subscribe, () => reads.of(vaultPath));
  useEffect(() => {
    void reads.readOnOpening(vaultPath);
    const cameBack = () => {
      if (document.visibilityState === 'visible') void reads.readOnReturn(vaultPath);
    };
    window.addEventListener('focus', cameBack);
    document.addEventListener('visibilitychange', cameBack);
    return () => {
      window.removeEventListener('focus', cameBack);
      document.removeEventListener('visibilitychange', cameBack);
    };
  }, [vaultPath]);
  const readAgain = useCallback(async () => {
    await reads.readAgain(vaultPath);
    return reads.of(vaultPath);
  }, [vaultPath]);
  return { ...shown, readAgain };
}
