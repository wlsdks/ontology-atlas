import type { ReactNode, RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import { plainTerminalsOf } from '../../../model/work/work-desk';
import { ChangedFiles, type ChangedFilesProps } from './ChangedFiles';
import { PlainTerminals, type PlainTerminalsProps } from './PlainTerminals';

/** What came of a task, beside its agent: what the agent said of it, the files it changed, and the terminals the person opened in its folder. */
export function ResultPane({ ref, came, read, taskName, titleOf, nowMs, arranged, file, ...terminals }: PlainTerminalsProps & Omit<ChangedFilesProps, 'isOverTerminal'> & { ref: RefObject<HTMLElement | null>; came: ReactNode }) {
  const t = useTranslations('workStatus.startWork');
  const isOverTerminal = plainTerminalsOf(terminals.task).length > 0;
  return (
    <aside ref={ref} aria-label={t('result')} data-testid="work-result" className="flex min-h-0 w-[var(--work-pane)] flex-none flex-col gap-3 py-4 pr-4">
      {/* A terminal below keeps its head and twelve rows. */}
      <div className={cn('flex flex-none flex-col gap-3', isOverTerminal ? 'max-h-[calc(100%-17.5rem)]' : 'max-h-[calc(100%-3.25rem)]')}>
        {came}
        <ChangedFiles read={read} taskName={taskName} titleOf={titleOf} nowMs={nowMs} arranged={arranged} file={file} isOverTerminal={isOverTerminal} />
      </div>
      <PlainTerminals {...terminals} />
    </aside>
  );
}
