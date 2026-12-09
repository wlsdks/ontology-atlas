import { useEffect, useState, type Ref } from 'react';
import { useTranslations } from 'use-intl';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { MOTION } from '@/shared/motion';

/**
 * The folder every wire ends at, with how many agents reach it now. A count that rises waits for
 * the wire that caused it to close (`--motion-settle`), so the two land as one event.
 */
export function FolderReach({
  folderName,
  count,
  total,
  tileRef,
}: {
  folderName: string | null;
  count: number;
  total: number;
  tileRef: Ref<HTMLSpanElement>;
}) {
  const t = useTranslations('agents.board');
  const shown = useSettledCount(count);
  return (
    <div
      data-testid="agents-folder-reach"
      data-count={count}
      className="flex min-w-0 flex-col items-center justify-center gap-2 text-center"
    >
      <span
        ref={tileRef}
        aria-hidden
        className="grid size-[72px] place-items-center rounded-panel border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] text-[color:var(--color-text-primary)]"
      >
        <FolderGlyph />
      </span>
      <span className="max-w-full truncate text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
        {folderName ?? t('folder.none')}
      </span>
      <span className="sr-only">{t('folder.count', { count, total })}</span>
      <span aria-hidden className="flex items-baseline gap-1">
        <span className="text-display leading-display-tight font-[var(--font-weight-emphasis)] tabular-nums text-[color:var(--color-text-primary)]">{shown}</span>
        <span className="text-label leading-label text-[color:var(--color-text-tertiary)]">/ {total}</span>
      </span>
      <span aria-hidden className="text-label leading-label text-[color:var(--color-text-tertiary)]">
        {t('folder.caption')}
      </span>
    </div>
  );
}

function useSettledCount(count: number): number {
  const reduced = usePrefersReducedMotion();
  const [shown, setShown] = useState(count);
  useEffect(() => {
    if (count === shown) return;
    const delayMs = reduced || count < shown ? 0 : MOTION.settle.duration * 1000;
    const timer = window.setTimeout(() => setShown(count), delayMs);
    return () => window.clearTimeout(timer);
  }, [count, reduced, shown]);
  return shown;
}

/** A folder holding three joined points: the folder as the place agents meet. */
function FolderGlyph() {
  return (
    <svg viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 9.5a2 2 0 0 1 2-2h6l2.5 3H26a2 2 0 0 1 2 2V24a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />
      <circle cx="12" cy="18" r="1.6" />
      <circle cx="20" cy="15" r="1.6" />
      <circle cx="20" cy="22" r="1.6" />
      <path d="M13.4 17.3l5.2-1.6M13.4 18.8l5.2 2.5" />
    </svg>
  );
}
