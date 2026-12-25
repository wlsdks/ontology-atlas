import type { ReactNode } from 'react';

import { StageLines, type StageLine } from './StageLines';

/** A line over or under a terminal, in the screen's own words, with what the person can do about it. */
export function StageStrip({ testId, text, lines, action }: { testId: string; text: string; lines?: readonly StageLine[]; action?: ReactNode }) {
  return (
    <div role="status" data-testid={testId} className="flex min-h-12 flex-none items-center gap-3 bg-[color:var(--color-frame)] py-2 pl-5 pr-3">
      <div className="min-w-0 flex-1">
        <p className="text-body leading-body text-[color:var(--color-text-primary)]">{text}</p>
        {lines && lines.length > 0 ? (
          <div className="mt-1.5 max-h-30 overflow-y-auto"><StageLines lines={lines} /></div>
        ) : null}
      </div>
      {action}
    </div>
  );
}
