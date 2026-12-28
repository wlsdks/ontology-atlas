import { RefreshCw } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { HarnessConflicts } from '@/entities/harness-conflicts';
import { Button } from '@/shared/ui';
import { ACTIONS_AS_ICONS } from '@/shared/ui/layout/page-header-bar';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/**
 * Conflicts' action in the page header: compare again. Nothing before the first answer, and nothing
 * for one worktree, which has nothing to compare and picks up a second one by itself.
 */
export function ConflictsHeaderActions({ conflicts }: { conflicts: Pick<HarnessConflicts, 'answer' | 'again' | 'compareAgain'> }) {
  const t = useTranslations('harnessConflicts');
  const { answer, again, compareAgain } = conflicts;
  if (answer === null || answer.state === 'oneWorktree') return null;
  return (
    <Button
      variant="ghost"
      size="sm"
      data-testid="harness-conflicts-again"
      className="border-[color:var(--color-border-soft)] text-[color:var(--color-text-secondary)]"
      title={t('status.again')}
      aria-busy={again}
      onClick={compareAgain}
    >
      <RefreshCw size={ICON_SIZE.sm} aria-hidden />
      <span className={ACTIONS_AS_ICONS.words}>{t('status.again')}</span>
    </Button>
  );
}
