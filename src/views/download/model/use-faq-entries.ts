import { useLocale, useTranslations } from 'use-intl';

import { LINUX_SHIPPED } from '@/shared/config/site/release-platforms.generated';

import type { FAQ_KEYS } from './faq';
import { linuxArgument } from './linux-argument';

export interface FaqEntry {
  key: (typeof FAQ_KEYS)[number];
  question: string;
  /** The answer, then any sentence that follows it; the page sets each as a paragraph. */
  paragraphs: string[];
}

/** Japanese and Chinese run sentences together; the others put a space between them. */
const JOINS_WITHOUT_SPACE = new Set(['ja', 'zh']);

/**
 * The FAQ as the page shows it and the FAQPage markup quotes it: one source, so the markup can
 * never say less than the page (the privacy answer's update check included).
 */
export function useFaqEntries(): { entries: FaqEntry[]; answerText: (entry: FaqEntry) => string } {
  const t = useTranslations('download.faq');
  const join = JOINS_WITHOUT_SPACE.has(useLocale()) ? '' : ' ';
  const entries: FaqEntry[] = [
    {
      key: 'requirements',
      question: t('items.requirements.q'),
      paragraphs: [t('items.requirements.a', { linux: linuxArgument(LINUX_SHIPPED) }), t('items.requirements.source')],
    },
    { key: 'privacy', question: t('items.privacy.q'), paragraphs: [t('items.privacy.a'), t('items.privacy.updates')] },
    { key: 'agentSummary', question: t('items.agentSummary.q'), paragraphs: [t('items.agentSummary.a')] },
    { key: 'difference', question: t('items.difference.q'), paragraphs: [t('items.difference.a')] },
  ];
  return { entries, answerText: (entry) => entry.paragraphs.join(join) };
}
