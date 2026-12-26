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
    <aside ref={ref} aria-label={t('result')} data-testid="work-result" className="flex min-h-0 w-[clamp(23.75rem,28vw,40rem)] flex-none flex-col border-l border-[color:var(--color-divider)] bg-[color:var(--color-elevated)]">
      {/* A terminal below keeps its head and twelve rows. */}
      <div className={cn('flex flex-none flex-col', isOverTerminal ? 'max-h-[calc(100%-16.75rem)]' : 'max-h-[calc(100%-2rem)]')}>
        {came}
        <ChangedFiles read={read} taskName={taskName} titleOf={titleOf} nowMs={nowMs} arranged={arranged} file={file} isOverTerminal={isOverTerminal} />
      </div>
      <PlainTerminals {...terminals} />
    </aside>
  );
}
