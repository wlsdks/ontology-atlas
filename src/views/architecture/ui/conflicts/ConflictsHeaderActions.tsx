import { RefreshCw } from 'lucide-react';
import { useFormatter, useNow, useTranslations } from 'use-intl';

import type { HarnessConflicts } from '@/entities/harness-conflicts';
import { Button, InfoHint } from '@/shared/ui';
import { ACTIONS_AS_ICONS } from '@/shared/ui/layout/page-header-bar';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { pairsCompared, readTime } from './conflict-text';

const MINUTE_MS = 60_000;

/**
 * Conflicts' actions in the page header: how the comparison works, and compare again. Nothing before the
 * first answer, and nothing for one worktree, which has nothing to compare and picks up a second by itself.
 */
export function ConflictsHeaderActions({ conflicts }: { conflicts: Pick<HarnessConflicts, 'answer' | 'last' | 'again' | 'compareAgain'> }) {
  const t = useTranslations('harnessConflicts');
  const harness = useTranslations('harness');
  const format = useFormatter();
  const now = useNow({ updateInterval: MINUTE_MS });
  const { answer, last, again, compareAgain } = conflicts;
  if (answer === null || answer.state === 'oneWorktree') return null;
  const readAt = last ? t(pairsCompared(last).compared === 0 ? 'status.tried' : 'status.checked', { time: readTime(format, last.readAtMs, now) }) : t('status.again');
  return (
    <>
      <InfoHint label={harness('info.label')}>
        <p className="text-label text-[color:var(--color-text-secondary)]">{t('about')}</p>
      </InfoHint>
      <Button
        variant="ghost"
        size="sm"
        data-testid="harness-conflicts-again"
        className="border-[color:var(--color-border-soft)] text-[color:var(--color-text-secondary)]"
        title={readAt}
        aria-busy={again}
        onClick={compareAgain}
      >
        <RefreshCw size={ICON_SIZE.sm} aria-hidden />
        <span className={ACTIONS_AS_ICONS.words}>{t(again ? 'status.reading' : 'status.again')}</span>
      </Button>
    </>
  );
}
