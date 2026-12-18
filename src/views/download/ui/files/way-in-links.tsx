import type { ReactNode } from 'react';
import { Link } from '@/shared/ui/routing/link';

export const INLINE_LINK_CLASS =
  'touch-hit-expand rounded-chip font-[var(--font-weight-emphasis)] text-[color:var(--color-indigo-text-soft)] underline decoration-[color:var(--color-indigo-a40)] underline-offset-4 hover:decoration-[color:var(--color-indigo-accent)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

/** The way in that needs no app file: the MCP server run from source. */
export function wayInLinks(testIdPrefix?: string) {
  return {
    guide: (chunks: ReactNode) => (
      <Link
        to="/$locale/guide/$segment/"
        params={{ segment: 'connect-agent' }}
        data-testid={testIdPrefix && `${testIdPrefix}-guide`}
        className={INLINE_LINK_CLASS}
      >
        {chunks}
      </Link>
    ),
  };
}
