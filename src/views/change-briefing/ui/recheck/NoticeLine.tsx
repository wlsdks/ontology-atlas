import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { MARKS_BRANCH, useGitHoldSentence } from '@/shared/lib/git/use-git-hold-sentence';
import type { BoardNotice } from '../../model/recheck-desk';

/** What a press of Still true, or its Undo, did not do as asked, in the words the recheck's runs use. */
export function NoticeLine({ notice, className }: { notice: BoardNotice | { kind: 'rewritten' | 'disk-differs'; names: readonly string[] }; className?: string }) {
  const t = useTranslations('changeBriefing.recheck');
  const waits = useTranslations('atlasGit');
  const failures = useTranslations('failures');
  const gitHold = useGitHoldSentence();
  const words = (): string => {
    switch (notice.kind) {
      case 'edited':
        // A document edited meanwhile is said under its own row.
        return notice.unread.length > 0 ? t('unread', { names: notice.unread.join(', ') }) : '';
      case 'uncommitted':
      case 'unmarkable':
        return `${notice.name}: ${t(notice.kind)}`;
      case 'awaits-merge':
        return `${notice.name}: ${t('aside.awaitsMerge', { branch: MARKS_BRANCH })}`;
      case 'code-moved':
        return t('codeMoved', { names: notice.name });
      case 'read-now':
        return t('readNow', { names: notice.name });
      case 'rewritten':
        return t('rewritten', { names: notice.names.join(', ') });
      case 'disk-differs':
        return t('diskDiffers', { names: notice.names.join(', ') });
      case 'held':
        return notice.reason === 'branch' ? t('heldBranch', { branch: notice.detail }) : t('heldGit', { reason: gitHold(notice) });
      case 'head-moved':
        return t('headMoved');
      case 'waits':
        return waits('turnWait', { behind: notice.behind });
      case 'not-begun':
        return failures(notice.code);
      case 'refused':
        return t('refused', { detail: notice.detail });
      case 'failed':
        return t('failed', { detail: notice.detail });
      case 'undo-held':
        return notice.reason === 'branch' ? t('undoHeldBranch', { branch: notice.detail }) : t('undoHeldGit', { reason: gitHold(notice) });
      case 'undo-refused':
        return t('undoRefused', { detail: notice.detail });
      case 'nothing-to-undo':
        return t('nothingToUndo');
    }
  };
  const text = words();
  if (text === '') return null;
  return <p role="status" data-testid="recheck-notice" data-notice={notice.kind} className={cn('text-label text-[color:var(--color-text-secondary)] [word-break:keep-all]', className)}>{text}</p>;
}
