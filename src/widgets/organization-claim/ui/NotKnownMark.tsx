import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

/**
 * Where no answer stands: the map's not-known stub, a short line ending in an open ring, in the
 * stub's own ink. It stands in a step mark's place, so a column of marks has no gap, and is named
 * for assistive technology with the folder's words for it.
 */
export function NotKnownMark({ size = 12, className }: { size?: number; className?: string }) {
  const t = useTranslations('organization');
  const word = t('notKnown');
  return (
    <span
      role="img"
      aria-label={word}
      title={word}
      data-testid="not-known-mark"
      className={cn('inline-flex flex-none text-[color:var(--organization-map-stub)]', className)}
    >
      <svg width={size} height={size} viewBox="0 0 12 12" aria-hidden focusable="false">
        <line x1="0.5" y1="6" x2="6.4" y2="6" stroke="currentColor" strokeWidth="1" />
        <circle cx="9" cy="6" r="2.6" fill="none" stroke="currentColor" strokeWidth="1" />
      </svg>
    </span>
  );
}
