import { Fragment } from 'react';

import { cn } from '@/shared/lib/cn';

import { homeShort } from '@/shared/lib/work-status/home-short';

/** What a sentence of the stage speaks of. A path or a branch says which it is; words and a command speak for themselves. */
export interface StageLine {
  label?: string;
  text: string;
}

/** The lines under a sentence of the stage, each with its label before it. */
export function StageLines({ lines, isQuiet = false }: { lines: readonly StageLine[]; isQuiet?: boolean }) {
  return (
    <div className={cn('grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-label leading-label', isQuiet ? 'text-[color:var(--color-text-tertiary)]' : 'text-[color:var(--color-text-secondary)]')}>
      {lines.map(({ label, text }) => (
        <Fragment key={`${label ?? ''}:${text}`}>
          {label === undefined ? null : <span className="text-[color:var(--color-text-tertiary)]">{label}</span>}
          <pre className={cn('whitespace-pre-wrap wrap-anywhere font-terminal text-code', label === undefined && 'col-span-2')}>{homeShort(text)}</pre>
        </Fragment>
      ))}
    </div>
  );
}
