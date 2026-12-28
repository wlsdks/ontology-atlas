import { useMemo } from 'react';
import { useTranslations } from 'use-intl';

import type { FirstWordsContent } from '@/shared/ui/agent-dock/first-words';
import type { FolderCounts } from '@/widgets/agent-talk-panel';

/** The first words of the folder's talk. Its questions are about the concept chosen on the screen, else name only what is there; none comes before all is counted. */
export function useFirstWords(counts: FolderCounts | null, concept: string | null): FirstWordsContent {
  const t = useTranslations('agentTalk.folderTalk');
  const tSuggest = useTranslations('agentTalk.suggest');
  return useMemo(() => {
    const isNew = counts?.concepts === 0;
    const aboutConcept = concept === null ? null : [tSuggest('explainSubject.label', { subject: concept }), tSuggest('subjectImpact.label', { subject: concept })];
    const questions = aboutConcept ?? (counts === null ? [] : isNew ? [t('ask.newFolder')] : [
      ...(counts.toReview > 0 ? [t('ask.review', { count: counts.toReview })] : []),
      ...(counts.changedLately > 0 ? [t('ask.changed', { count: counts.changedLately, days: counts.latelyDays })] : []),
      t('ask.oddest'),
    ]);
    return { title: t('begin'), more: isNew ? t('beginNew') : null, asks: t('asks'), questions };
  }, [concept, counts, t, tSuggest]);
}
