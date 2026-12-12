import { useEffect } from 'react';
import { Info } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/**
 * Shown, not asked: from connecting a repository until its first check ends, at the top of the
 * section tabs and inside Improve's not-checked block. No check of the repository starts until this
 * has rendered once, so it reports that after the commit that painted it; the caller keeps it to
 * once per repository.
 */
export function ImproveFirstCheckNotice({ onRendered }: { onRendered: (() => void) | null }) {
  const t = useTranslations('harnessImprove');
  useEffect(() => {
    onRendered?.();
  }, [onRendered]);
  return (
    <p
      role="note"
      data-testid="harness-improve-notice"
      className="flex max-w-[var(--measure-prose)] flex-none items-start gap-2 text-body text-[color:var(--color-text-secondary)]"
    >
      <Info size={ICON_SIZE.sm} aria-hidden className="mt-[0.2em] flex-none text-[color:var(--color-text-tertiary)]" />
      <span>{t('notice.firstCheck')}</span>
    </p>
  );
}
