import type { ReactNode, RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { TakeBackQuestion } from '@/widgets/git-repository';

import { RESULT_GROUND_CLASS, RESULT_WIDTH_CLASS } from '../work-classes';
import { ChangedFiles, type ChangedFilesProps } from './ChangedFiles';
import { UndoRow } from './UndoRow';
import { useTaskUndo } from './use-task-undo';

/** What came of a task, beside its agent: who works on it now, what is left to do, what the agent said of it, and the files it changed. Once all rest, who worked on it comes last. */
export function ResultPane({ ref, subagents, isAtWork, left, came, task, mergedInto, ...files }: Omit<ChangedFilesProps, 'undo' | 'isUndone'> & { task: StartedTask; /** The base branch that holds its work already, which an undo here does not reach. */ mergedInto: string | null; ref: RefObject<HTMLElement | null>; subagents: ReactNode; isAtWork: boolean; left: ReactNode; came: ReactNode }) {
  const t = useTranslations('workStatus.startWork');
  const undo = useTaskUndo(task, isAtWork);
  const listed = files.read?.kind === 'read' ? files.read.files.map(({ path }) => path) : [];
  const saysOfOthers = (named: ReadonlySet<string>) => {
    const count = listed.filter((path) => !named.has(path)).length;
    const says = [mergedInto === null ? null : t('pane.undoMerged', { base: mergedInto }), count > 0 ? t('pane.undoOthers', { count }) : null].filter((line) => line !== null);
    return says.length > 0 ? says.join(' ') : null;
  };
  return (
    <aside ref={ref} aria-label={t('result')} data-testid="work-result" className={cn('flex min-h-0 flex-none flex-col gap-2', RESULT_GROUND_CLASS, RESULT_WIDTH_CLASS)}>
      {isAtWork ? subagents : null}
      {left}
      {came}
      <ChangedFiles {...files} isUndone={!isAtWork && undo.back !== null} undo={isAtWork ? null : <UndoRow undo={undo} hasFiles={listed.length > 0} />} />
      <TakeBackQuestion takeBack={undo.takeBack} requests={undo.requests} ofTask={{ folder: task.folder, saysOfOthers }} />
      {isAtWork ? null : subagents}
    </aside>
  );
}
