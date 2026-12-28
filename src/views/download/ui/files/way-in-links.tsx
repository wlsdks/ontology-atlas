import type { ReactNode } from 'react';
import { GITHUB_REPO_URL } from '@/shared/config/site/social-links';
import { Link } from '@/shared/ui/routing/link';

export const INLINE_LINK_CLASS =
  'touch-hit-expand rounded-chip font-[var(--font-weight-emphasis)] text-[color:var(--color-indigo-text-soft)] underline decoration-[color:var(--color-indigo-a40)] underline-offset-4 hover:decoration-[color:var(--color-indigo-accent)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

/** The links the page's translated sentences hold. */
export const SENTENCE_LINKS = {
  /** The way in that needs no app file: the MCP server run from source. */
  guide: (chunks: ReactNode) => (
    <Link to="/$locale/guide/$segment/" params={{ segment: 'connect-agent' }} data-testid="download-other-guide" className={INLINE_LINK_CLASS}>
      {chunks}
    </Link>
  ),
  policy: (chunks: ReactNode) => (
    <Link to="/$locale/guide/$segment/" params={{ segment: 'code-signing' }} className={INLINE_LINK_CLASS}>
      {chunks}
    </Link>
  ),
  releases: (chunks: ReactNode) => (
    <a href={`${GITHUB_REPO_URL}/releases`} target="_blank" rel="noreferrer noopener" className={INLINE_LINK_CLASS}>
      {chunks}
    </a>
  ),
};
