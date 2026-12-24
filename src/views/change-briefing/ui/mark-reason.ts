import { useTranslations } from 'use-intl';
import type { MarkReason } from '../model/concept-mark';

/** Why a mark stands that no `path:` backs, whole and in two words; both `null` for one that has it. */
export function useMarkReason(): { sentence: (reason: MarkReason) => string | null; short: (reason: MarkReason) => string | null } {
  const t = useTranslations('changeBriefing.markReason');
  return {
    sentence: (reason) => reason.kind === 'path' ? null : reason.kind === 'text' ? t('text') : reason.folder ? t('near', { folder: reason.folder }) : t('nearTop'),
    short: (reason) => reason.kind === 'path' ? null : t(reason.kind === 'text' ? 'textShort' : 'nearShort'),
  };
}
