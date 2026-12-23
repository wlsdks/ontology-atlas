import { useTranslations } from 'use-intl';

import type { MissingAnswer } from '@/shared/lib/organization/hand-statement';

/** Beside a hand form's greyed button: the one answer it still waits for, in the form's order. */
export function MissingAnswerLine({ missing }: { missing: MissingAnswer | null }) {
  const t = useTranslations('organization');
  if (missing === null) return null;
  return (
    <p data-testid="hand-form-missing" data-missing={missing} className="mr-auto min-w-0 text-label leading-label text-[color:var(--color-text-tertiary)]">
      {t(`map.hand.missing.${missing}`)}
    </p>
  );
}
