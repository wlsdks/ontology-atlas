import { useLocale } from 'use-intl';

/** What stands between two sentences: Japanese and Chinese end one with a full-width mark that holds its own room. */
export const useSentenceGap = (): string => (['ja', 'zh'].includes(useLocale()) ? '' : ' ');

/** The texts the page around the scenes is set in. */
const LOUD = 'font-[var(--font-weight-emphasis)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)] [text-wrap:balance]';
export const CLAIM_CLASS = `text-site-claim leading-site-claim ${LOUD}`;
export const HEADING_CLASS = `whitespace-pre-line text-site-heading leading-site-heading ${LOUD}`;
export const LEAD_CLASS = 'mx-auto max-w-[40rem] break-keep text-title leading-[1.625rem] text-[color:var(--color-text-secondary)] [text-wrap:balance]';
/** What is said of an example, and the control under it: read after the window, so in the quiet ink. */
export const FOOT_CLASS = 'relative z-3 mt-6 flex min-h-16 flex-col items-center gap-1 px-8 text-center text-title leading-title text-[color:var(--color-text-tertiary)]';
export const PLAY_CLASS = 'text-title text-[color:var(--color-text-tertiary)]';
export const SENTENCE_LINK_CLASS =
  'touch-hit-expand rounded-chip whitespace-nowrap text-[color:var(--color-text-secondary)] underline decoration-[color:var(--color-border-strong)] underline-offset-4 hover:text-[color:var(--color-text-primary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
