import { useCallback } from 'react';
import { useTranslations } from 'use-intl';

import { useDayFormat, writtenDay } from '@/shared/lib/locale-text/use-day-format';

/** Who said a document was right and when, as its frontmatter has it. */
export interface PastReview {
  by: string | null | undefined;
  on: unknown;
}

/** The one sentence for a document that changed after a person said it was right, the same on the map, in the document and in full detail. */
export function useChangedSinceReviewLine(): (review: PastReview) => string {
  const t = useTranslations('docsVault.documentBand');
  const formatDay = useDayFormat();
  return useCallback(({ by, on }) => {
    const reviewed = writtenDay(on);
    if (reviewed === null) return by ? t('changedByUndated', { name: by }) : t('changedUndated');
    const date = formatDay(reviewed.day, reviewed.timeZone);
    return by ? t('changedBy', { name: by, date }) : t('changed', { date });
  }, [formatDay, t]);
}
