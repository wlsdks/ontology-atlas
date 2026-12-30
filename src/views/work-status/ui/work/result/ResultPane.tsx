import type { ReactNode, RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import { RESULT_GROUND_CLASS, RESULT_WIDTH_CLASS } from '../work-classes';
import { ChangedFiles, type ChangedFilesProps } from './ChangedFiles';

/** What came of a task, beside its agent: who works on it now, what is left to do, what the agent said of it, and the files it changed. Once all rest, who worked on it comes last. */
export function ResultPane({ ref, subagents, isAtWork, left, came, ...files }: ChangedFilesProps & { ref: RefObject<HTMLElement | null>; subagents: ReactNode; isAtWork: boolean; left: ReactNode; came: ReactNode }) {
  const t = useTranslations('workStatus.startWork');
  return (
    <aside ref={ref} aria-label={t('result')} data-testid="work-result" className={cn('flex min-h-0 flex-none flex-col gap-2', RESULT_GROUND_CLASS, RESULT_WIDTH_CLASS)}>
      {isAtWork ? subagents : null}
      {left}
      {came}
      <ChangedFiles {...files} />
      {isAtWork ? null : subagents}
    </aside>
  );
}
