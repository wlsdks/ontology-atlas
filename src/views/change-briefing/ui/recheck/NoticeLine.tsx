import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { useGitHoldSentence } from '@/shared/lib/git/use-git-hold-sentence';
import type { BoardNotice } from '../../model/use-recheck-board';

/** Why a press of Still true, or its Undo, changed nothing, in the words the recheck's runs use. */
export function NoticeLine({ notice, className }: { notice: BoardNotice; className?: string }) {
  const t = useTranslations('changeBriefing.recheck');
  const gitHold = useGitHoldSentence();
  // A document edited meanwhile is said under its own row.
  if (notice.kind === 'edited' && notice.unread.length === 0) return null;
  const text = notice.kind === 'held'
    ? notice.reason === 'branch' ? t('heldBranch', { branch: notice.detail }) : t('heldGit', { reason: gitHold(notice.detail) })
    : notice.kind === 'head-moved' ? t('headMoved')
      : notice.kind === 'edited' ? t('unread', { names: notice.unread.join(', ') })
        : notice.kind === 'refused' ? t('refused', { detail: notice.detail })
          : notice.kind === 'failed' ? t('failed', { detail: notice.detail })
            : t('undoRefused', { detail: notice.detail });
  return <p role="status" data-testid="recheck-notice" data-notice={notice.kind} className={cn('text-label text-[color:var(--color-text-secondary)] [word-break:keep-all]', className)}>{text}</p>;
}
