import type { ReactNode, RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { ChangedFiles, type ChangedFilesProps } from './ChangedFiles';

/** What came of a task, beside its agent: what the agent said of it, and the files it changed. */
export function ResultPane({ ref, came, ...files }: ChangedFilesProps & { ref: RefObject<HTMLElement | null>; came: ReactNode }) {
  const t = useTranslations('workStatus.startWork');
  return (
    <aside ref={ref} aria-label={t('result')} data-testid="work-result" className="flex min-h-0 w-[clamp(20rem,22vw,23.75rem)] flex-none flex-col gap-3 py-4 pr-4">
      {came}
      <ChangedFiles {...files} />
    </aside>
  );
}
