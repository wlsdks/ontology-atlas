import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { Link } from '@/shared/ui/routing/link';
import { cn } from '@/shared/lib/cn';
import { filesFor, RELEASE_FILES } from '../../lib/release/release-files';

export const INLINE_LINK_CLASS =
  'touch-hit-expand rounded-chip font-[var(--font-weight-emphasis)] text-[color:var(--color-indigo-text-soft)] underline decoration-[color:var(--color-indigo-a40)] underline-offset-4 hover:decoration-[color:var(--color-indigo-accent)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

/** Whether the release the site names carries Linux files; the sentences below drop Linux once it does. */
export const LINUX_SHIPPED = filesFor(RELEASE_FILES, 'linux').length > 0;

/** The `{linux}` argument of every sentence that names the computers without an app file. */
export const linuxArgument = (linuxShipped: boolean) => (linuxShipped ? 'shipped' : 'none');

/** The two ways in that need no app file: the sample map and the MCP server run from source. */
export function wayInLinks(testIdPrefix?: string) {
  return {
    sample: (chunks: ReactNode) => (
      <Link to="/$locale/sample/" data-testid={testIdPrefix && `${testIdPrefix}-sample`} className={INLINE_LINK_CLASS}>
        {chunks}
      </Link>
    ),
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

/**
 * One sentence for the computers the app does not run on: it names the ones that have it and sends
 * everyone else to the sample map or the MCP server run from source. A user agent cannot tell an
 * Apple Silicon Mac from an Intel one, so every visitor reads it.
 */
export function OtherComputers({ className, linuxShipped = LINUX_SHIPPED }: { className?: string; linuxShipped?: boolean }) {
  const t = useTranslations('download');
  return (
    <p
      data-testid="gateway-other-computers"
      className={cn('max-w-[40rem] break-keep text-body leading-body text-[color:var(--color-text-tertiary)]', className)}
    >
      {t.rich('otherComputers', { linux: linuxArgument(linuxShipped), ...wayInLinks('gateway-other') })}
    </p>
  );
}
