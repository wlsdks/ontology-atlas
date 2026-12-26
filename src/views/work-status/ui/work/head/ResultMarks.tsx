import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { overlapsOf } from '../../../model/work/changed-parts';
import type { TaskChangesRead } from '../../../model/work/changes-reader';
import type { ProgramState } from '../../../model/work/work-desk';
import { Lines, useLineFigures } from '../Lines';
import { OverlapGlyph } from '../OverlapGlyph';

export interface ResultMark {
  key: 'came' | 'terminal' | 'overlap' | 'lines';
  said: string;
  shown: ReactNode;
}

/** What the folded result panel would show, from the left: what came of the task, while it is unread, a terminal that ended, tasks that overlap, the lines. */
export function useResultMarks(came: string | null, ends: readonly ProgramState[], changes: TaskChangesRead | null, taskName: (task: string) => string | null): ResultMark[] {
  const t = useTranslations('workStatus.startWork.marks');
  const figures = useLineFigures();
  const marks: ResultMark[] = came === null ? [] : [{ key: 'came', said: came, shown: <span className="text-[color:var(--color-text-primary)]">{came}</span> }];
  const worst = ends.includes('failed') ? 'terminalFailed' : ends.includes('finished') ? 'terminalFinished' : null;
  if (worst) marks.push({ key: 'terminal', said: t(worst), shown: <span className={worst === 'terminalFailed' ? 'text-[color:var(--terminal-red)]' : undefined}>{t(worst)}</span> });
  if (changes?.kind !== 'read') return marks;
  const overlaps = overlapsOf(changes, taskName).length;
  if (overlaps > 0) {
    const said = t('overlap', { count: overlaps });
    marks.push({ key: 'overlap', said, shown: <span className="flex items-center gap-1.25"><OverlapGlyph />{said}</span> });
  }
  const { added, removed } = figures(changes.total);
  if (added || removed) marks.push({ key: 'lines', said: [added, removed].filter(Boolean).join(' '), shown: <Lines sum={changes.total} /> });
  return marks;
}
