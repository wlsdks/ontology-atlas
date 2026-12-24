import { useTranslations } from 'use-intl';

import { isCleanupBusy, pressCleanup, removedCount, useCleanup } from '../model/cleanup-run';

/** The button that cleans up merged worktrees, wherever it stands: a run hidden from view is told on it, and a press opens it again. */
export function useCleanupPress(root: string, baseBranch: string | null, merged: number) {
  const t = useTranslations('workStatus.cleanup');
  const cleanup = useCleanup();
  const isHiddenRun = isCleanupBusy(cleanup) && !cleanup.open;
  return {
    isHiddenRun,
    label: isHiddenRun && cleanup.phase === 'removing' ? t('header.running', { done: removedCount(cleanup), total: cleanup.rows.length }) : t('button', { count: merged }),
    hint: t('buttonHint', { base: baseBranch ?? 'main' }),
    press: () => void pressCleanup(root),
  };
}
