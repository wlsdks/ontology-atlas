import { useTranslations } from 'use-intl';
import type { MarkReason } from '../model/concept-mark';

/** What a mark no path backs rests on, whole and in two words; both `null` for one a path backs. */
export function useMarkReason(): { sentence: (reason: MarkReason) => string | null; short: (reason: MarkReason) => string | null } {
  const t = useTranslations('changeBriefing.markReason');
  return {
    sentence: (reason) => reason.kind === 'path' ? null : reason.folder ? t('near', { folder: reason.folder }) : t('nearTop'),
    short: (reason) => reason.kind === 'path' ? null : t('nearShort'),
  };
}
