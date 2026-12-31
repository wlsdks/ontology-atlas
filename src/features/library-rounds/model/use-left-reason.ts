import { useCallback } from 'react';
import { useTranslations } from 'use-intl';

import type { RecheckConcept } from '@/entities/library-round';

/** Why Atlas, and not the agent, left a concept undecided; `null` where the agent's own reason says it. */
export function useLeftReason(): (concept: Pick<RecheckConcept, 'leftReason' | 'leftPath'>) => string | null {
  const t = useTranslations('library.rounds.leftReason');
  return useCallback(({ leftReason, leftPath }) => {
    switch (leftReason) {
      case 'no-answer': return t('noAnswer');
      case 'changed-meanwhile': return t('changedMeanwhile');
      case 'refused-path': return t('refusedPath', { path: leftPath ?? '' });
      case 'cut-unread': return t('cutUnread', { path: leftPath ?? '' });
      case 'too-large': return t('tooLarge');
      case 'mark-failed': return t('markFailed');
      default: return null;
    }
  }, [t]);
}
