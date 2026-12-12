import { useEffect } from 'react';
import { useTranslations } from 'use-intl';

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
      className="max-w-[var(--measure-prose)] flex-none text-body text-[color:var(--color-text-secondary)]"
    >
      {t('notice.firstCheck')}
    </p>
  );
}
