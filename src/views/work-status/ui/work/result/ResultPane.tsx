import type { RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { plainTerminalsOf } from '../../../model/work/work-desk';
import { ChangedFiles, type ChangedFilesProps } from './ChangedFiles';
import { PlainTerminals, type PlainTerminalsProps } from './PlainTerminals';

/** What came of a task, beside its agent: the files it changed, and the terminals the person opened in its folder. */
export function ResultPane({ ref, read, taskName, titleOf, nowMs, arranged, file, ...terminals }: PlainTerminalsProps & Omit<ChangedFilesProps, 'isOverTerminal'> & { ref: RefObject<HTMLElement | null> }) {
  const t = useTranslations('workStatus.startWork');
  return (
    <aside ref={ref} aria-label={t('result')} data-testid="work-result" className="flex min-h-0 w-[clamp(23.75rem,28vw,40rem)] flex-none flex-col border-l border-[color:var(--color-divider)] bg-[color:var(--color-elevated)]">
      <ChangedFiles read={read} taskName={taskName} titleOf={titleOf} nowMs={nowMs} arranged={arranged} file={file} isOverTerminal={plainTerminalsOf(terminals.task).length > 0} />
      <PlainTerminals {...terminals} />
    </aside>
  );
}
