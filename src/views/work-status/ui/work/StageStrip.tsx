import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

import { StageLines, type StageLine } from './StageLines';

/** A line over or under a terminal, in the screen's own words, with what the person can do about it. */
export function StageStrip({ testId, text, lines, action, isUnder = false }: { testId: string; /** What comes under it draws its own line. */ isUnder?: boolean; text: string; lines?: readonly StageLine[]; action?: ReactNode }) {
  return (
    <div role="status" data-testid={testId} className={cn('flex min-h-11 flex-none items-center gap-3 border-[color:var(--color-divider)] bg-[color:var(--color-elevated)] px-4.5 py-2', isUnder ? 'border-t' : 'border-y first:border-t-0')}>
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
