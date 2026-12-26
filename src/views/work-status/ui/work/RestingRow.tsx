import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import { FolderPath } from '../ask/FolderPath';
import { StageLines, type StageLine } from './StageLines';
import { COLUMN_CLASS } from './talk/talk-classes';

/** Under the conversation of a task that no agent runs: that it rests, how it goes on, and where it was worked in. */
export function RestingRow({ task, text, lines, children }: { task: StartedTask; text: string; lines?: readonly StageLine[]; children: ReactNode }) {
  const t = useTranslations('workStatus.startWork');
  return (
    <div data-testid="work-resting-row" className={cn(COLUMN_CLASS, 'grid flex-none gap-2 pb-4 pt-2')}>
      <div className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-2 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] py-2 pl-[var(--card-pad)] pr-2">
        <div className="min-w-0 flex-1 basis-50">
          <p role="status" data-testid="work-agent-ended" className="text-body leading-body text-[color:var(--color-text-secondary)]">{text}</p>
          {lines && lines.length > 0 ? <div className="mt-1.5 max-h-30 overflow-y-auto"><StageLines lines={lines} /></div> : null}
        </div>
        {children}
      </div>
      <div data-testid="work-resting-place" className="flex min-w-0 gap-x-4 px-[var(--card-pad)] text-label leading-label text-[color:var(--color-text-tertiary)]">
        <span className="flex min-w-0 gap-1.5"><span className="flex-none">{t('folder')}</span><FolderPath path={task.folder} /></span>
        <span className="flex min-w-0 gap-1.5"><span className="flex-none">{t('branch')}</span><span title={task.branch} className="min-w-0 truncate font-mono">{task.branch}</span></span>
      </div>
    </div>
  );
}
