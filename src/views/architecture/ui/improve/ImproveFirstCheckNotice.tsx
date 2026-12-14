import { useEffect } from 'react';
import { useTranslations } from 'use-intl';

import { controlClass } from '@/shared/ui';

/**
 * Shown, not asked: from connecting a repository until its first check ends, one line at the top of
 * the section tabs with a way to Improve. No check of the repository starts until this or Improve's
 * first-check panel has rendered once, so it reports that after the commit that painted it; the
 * caller keeps it to once per repository.
 */
export function ImproveFirstCheckNotice({ onRendered, onOpen }: { onRendered: (() => void) | null; onOpen: () => void }) {
  const t = useTranslations('harnessImprove');
  useEffect(() => {
    onRendered?.();
  }, [onRendered]);
  return (
    <p role="note" data-testid="harness-improve-notice" className="flex flex-none flex-wrap items-baseline gap-x-2 text-label text-[color:var(--color-text-tertiary)]">
      <span>{t('shell.line')}</span>
      <button
        type="button"
        data-testid="harness-improve-notice-open"
        onClick={onOpen}
        className={controlClass({ shape: 'link', size: 'sm', tone: 'secondary', hoverInk: 'strong' })}
      >
        {t('shell.open')}
      </button>
    </p>
  );
}
