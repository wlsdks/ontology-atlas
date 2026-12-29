import { useLocale } from 'use-intl';

/** What stands between two sentences: Japanese and Chinese end one with a full-width mark that holds its own room. */
export const useSentenceGap = (): string => (['ja', 'zh'].includes(useLocale()) ? '' : ' ');

/** The texts the page is set in. */
const LOUD = 'font-[var(--font-weight-emphasis)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)] [text-wrap:balance]';
export const CLAIM_CLASS = `text-site-claim leading-site-claim ${LOUD}`;
export const HEADING_CLASS = `whitespace-pre-line text-site-heading leading-site-heading ${LOUD}`;
export const SENTENCE_LINK_CLASS =
  'touch-hit-expand rounded-chip whitespace-nowrap text-[color:var(--color-text-secondary)] underline decoration-[color:var(--color-border-strong)] underline-offset-4 hover:text-[color:var(--color-text-primary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
