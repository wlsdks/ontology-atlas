import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { SectionTitle } from './DeskEntry';

/**
 * One row over the leads: how many passages were found, the scope glyph and the report action.
 * Under a report the row only names what follows, since the report carries scope and actions.
 */
export function DeskResultsHead({ count, underReport, coverageInfo, reportAction }: {
  count: number;
  underReport: boolean;
  coverageInfo: ReactNode;
  reportAction: ReactNode;
}) {
  const t = useTranslations('library.questionDesk');
  const locale = useLocale();
  return <div data-testid="question-desk-results-head" className="flex min-h-8 items-center justify-between gap-3">
    <div aria-live="polite" className="flex min-w-0 items-center gap-1.5">
      <SectionTitle id="question-desk-results-title" count={underReport ? null : count.toLocaleString(locale)}>
        {underReport ? t('passagesUnderReport') : t('resultsHead')}
      </SectionTitle>
      {underReport ? null : coverageInfo}
    </div>
    {underReport ? null : reportAction}
  </div>;
}
