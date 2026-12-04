import { useTranslations } from 'use-intl';

import { TRANSCRIPT_NOTICE_CLASS } from './notice-class';

/**
 * Writes applied without review one after another, as one line that counts them. The files are
 * named where the conversation lists what it changed, with undo.
 */
export function AppliedRunNotice({ count }: { count: number }) {
  const t = useTranslations('acpChat');
  return (
    <p data-acp-entry="notice" data-notice="applied-without-review" data-notice-count={count} className={TRANSCRIPT_NOTICE_CLASS}>
      {t('notice.appliedWithoutReviewCount', { count })}
    </p>
  );
}
