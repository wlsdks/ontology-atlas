import type { ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';

import { cn } from '@/shared/lib/cn';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** What the band stands for: something only a person can settle, a text that moved on, a fault. */
export type DocumentBandMark = 'question' | 'changed' | 'fault';

/**
 * One line about a document, over its text and wider than it, so its words keep the text's left edge.
 * On a page narrower than the column it stands 8px inside, or it would cover the edge a list row joins.
 */
export function DocumentBand({ mark, dense = false, className, children, ...rest }: {
  /** Absent where the band lists several things, each with its own press. */
  mark?: DocumentBandMark;
  /** Beside the text being written: one quiet line with nothing to press. */
  dense?: boolean;
  className?: string;
  children: ReactNode;
  'data-testid'?: string;
}) {
  return (
    <div
      {...rest}
      data-mark={mark}
      className={cn(
        'relative rounded-card bg-[color:var(--color-overlay-2)] px-10 @max-[37rem]:mx-2 @max-[37rem]:px-8',
        dense ? 'py-3 text-body leading-body text-[color:var(--color-text-secondary)]' : 'pt-4 pb-4.5',
        className,
      )}
    >
      {mark ? (
        <span aria-hidden className={cn('absolute left-3 @max-[37rem]:left-1 flex w-3.5 items-center justify-center', dense ? 'top-3 h-5' : 'top-4 h-6')}>
          <BandMark mark={mark} />
        </span>
      ) : null}
      {children}
    </div>
  );
}

/** The band's place over the text: it folds as a leaving row does once nothing is left to do. */
export function DocumentBandFold({ exiting, children }: { exiting: boolean; children: ReactNode }) {
  return (
    <div
      inert={exiting || undefined}
      className={cn(
        'mx-auto grid max-w-[var(--measure-doc-column)] transition-[grid-template-rows,opacity] duration-[var(--motion-fast)] ease-[var(--motion-ease)] motion-reduce:transition-none',
        exiting ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100',
      )}
    >
      <div className="@container min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}

function BandMark({ mark }: { mark: DocumentBandMark }) {
  if (mark === 'fault') return <TriangleAlert size={ICON_SIZE.md} className="text-[color:var(--color-status-warning)]" />;
  if (mark === 'changed') return <span className="size-3 rounded-full border-[1.5px] border-dashed border-[color:var(--color-text-secondary)]" />;
  return <span className="size-2 rotate-45 bg-[color:var(--color-text-primary)]" />;
}
