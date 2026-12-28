import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

import { StageLines, type StageLine } from './StageLines';
import { COLUMN_CLASS } from './talk/talk-classes';
import { RAISED_CLASS } from './work-classes';

/** Under the conversation of a task that no agent runs: that it rests, and how it goes on. */
export function RestingRow({ text, lines, children }: { text: string; lines?: readonly StageLine[]; children: ReactNode }) {
  return (
    <div data-testid="work-resting-row" className={cn(COLUMN_CLASS, 'flex-none pb-4 pt-2')}>
      <div className={cn('flex min-h-13 flex-wrap items-center gap-x-3 gap-y-2 rounded-panel py-2 pl-4 pr-2', RAISED_CLASS)}>
        <div className="min-w-0 flex-1 basis-50">
          <p role="status" data-testid="work-agent-ended" className="text-body leading-body text-[color:var(--color-text-secondary)]">{text}</p>
          {lines && lines.length > 0 ? <div className="mt-1.5 max-h-30 overflow-y-auto"><StageLines lines={lines} /></div> : null}
        </div>
        {children}
      </div>
    </div>
  );
}
