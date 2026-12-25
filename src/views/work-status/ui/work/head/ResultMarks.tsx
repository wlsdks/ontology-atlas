import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { ProgramState } from '../../../model/work/work-desk';

/** What a task changed so far, once the read of its folder tells it. */
export interface TaskChanges {
  added: number;
  removed: number;
  /** Other tasks that changed the same file or the same part of the map. */
  overlaps: number;
}

export interface ResultMark {
  key: 'terminal' | 'overlap' | 'lines';
  said: string;
  shown: ReactNode;
}

const Overlap = () => (
  <svg aria-hidden width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" className="flex-none text-[color:var(--color-text-primary)]">
    <circle cx="4.9" cy="7" r="3.9" />
    <circle cx="9.1" cy="7" r="3.9" />
    <path d="M7 3.7a3.9 3.9 0 0 1 0 6.6a3.9 3.9 0 0 1 0-6.6z" fill="currentColor" stroke="none" />
  </svg>
);

/** What the folded result panel would show, from the left: a terminal that ended, tasks that overlap, the lines. */
export function useResultMarks(ends: readonly ProgramState[], changes: TaskChanges | null): ResultMark[] {
  const t = useTranslations('workStatus.startWork.marks');
  const marks: ResultMark[] = [];
  const worst = ends.includes('failed') ? 'terminalFailed' : ends.includes('finished') ? 'terminalFinished' : null;
  if (worst) marks.push({ key: 'terminal', said: t(worst), shown: <span className={worst === 'terminalFailed' ? 'text-[color:var(--terminal-red)]' : undefined}>{t(worst)}</span> });
  if (changes && changes.overlaps > 0) {
    const said = t('overlap', { count: changes.overlaps });
    marks.push({ key: 'overlap', said, shown: <span className="flex items-center gap-1.25"><Overlap />{said}</span> });
  }
  if (changes && changes.added + changes.removed > 0) {
    const [added, removed] = [`+${changes.added}`, `−${changes.removed}`];
    marks.push({
      key: 'lines',
      said: [changes.added > 0 && added, changes.removed > 0 && removed].filter(Boolean).join(' '),
      shown: (
        <span className="flex gap-1.75 text-label leading-label tabular-nums">
          {changes.added > 0 ? <span className="text-[color:var(--terminal-green)]">{added}</span> : null}
          {changes.removed > 0 ? <span className="text-[color:var(--terminal-red)]">{removed}</span> : null}
        </span>
      ),
    });
  }
  return marks;
}
