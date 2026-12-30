import { useTranslations } from 'use-intl';

import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { homeShort } from '@/shared/lib/work-status/home-short';

import type { FolderPress } from '../../../model/work/task-folders';

/** Why the last press on a task's folder did not end whole; `null` while it runs or where there was none. */
export function usePressWords(): (press: FolderPress | undefined) => string | null {
  const t = useTranslations('workStatus.worktreeCard');
  const sentenceOf = useFailureSentence();
  return (press) => {
    switch (press?.is) {
      case 'leftOnDisk':
        return t('leftOnDisk', { folder: homeShort(press.folder) });
      case 'filesHeld':
        return t('inTheWay', { count: press.files });
      case 'stillListed':
        return t('stillListed');
      case 'failed':
        return sentenceOf(press.failure, t('notKnown')).sentence;
      case 'unknown':
        return t('notKnown');
      default:
        return null;
    }
  };
}
