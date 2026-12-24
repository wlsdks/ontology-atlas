import { useCallback } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { conceptSectionOf, isWrittenIn, type SectionHeading } from './concept-sections';

/** Our section headings in the reader's language, where `body` is written in it; an English body keeps its own. */
export function useSectionHeading(body: string | null): SectionHeading {
  const t = useTranslations('conceptSections');
  const translates = isWrittenIn(useLocale(), body ?? '');
  return useCallback((heading) => {
    const section = translates ? conceptSectionOf(heading) : null;
    return section === null ? heading : t(section);
  }, [t, translates]);
}
