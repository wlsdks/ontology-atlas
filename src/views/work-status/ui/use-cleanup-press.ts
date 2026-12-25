import { useTranslations } from 'use-intl';

import { cleanupStanding, isCleanupBusy, pressCleanup, putBackAsked, putBackCount, removedCount, useCleanup } from '../model/cleanup-run';

/**
 * The button that cleans up merged worktrees, wherever it stands: a run or a result hidden from view is
 * told on it in place of `idle`, and a press opens it again.
 */
export function useCleanupPress(root: string, baseBranch: string | null, idle: string) {
  const t = useTranslations('workStatus.cleanup');
  const cleanup = useCleanup();
  const label = () => {
    if (cleanup.open) return idle;
    if (cleanup.phase === 'removing') return t('header.running', { done: removedCount(cleanup), total: cleanup.rows.length });
    if (cleanup.phase !== 'done' || cleanup.root !== root) return idle;
    const standing = cleanupStanding(cleanup);
    if (standing === 'removed') return t('header.done', { count: removedCount(cleanup) });
    return standing === 'puttingBack' ? t('title.puttingBack') : t('putBack.done', { count: putBackCount(cleanup), total: putBackAsked(cleanup) });
  };
  return {
    isHiddenRun: isCleanupBusy(cleanup) && !cleanup.open,
    label: label(),
    hint: t('buttonHint', { base: baseBranch ?? 'main' }),
    press: () => void pressCleanup(root),
  };
}
