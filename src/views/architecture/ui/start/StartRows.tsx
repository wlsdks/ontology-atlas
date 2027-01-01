import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';

import type { StartRowId } from '../../model/start-hero';

export interface StartRow {
  id: StartRowId;
  answer: ReactNode;
  second?: ReactNode;
  /** The answer names something broken. */
  isFault?: boolean;
  press?: ReactNode;
}

/** One set of columns for every row, so the answers and the presses line up however long each is. */
const COLUMNS = 'grid grid-cols-[17.5rem_minmax(0,1fr)_minmax(9.5rem,auto)] gap-x-6 @min-[75rem]/harness:grid-cols-[22rem_minmax(0,1fr)_minmax(0,1fr)_minmax(9.5rem,auto)]';

/** A press that only opens a tab is plain; one that does something, or has something waiting, is boxed. */
export function OpenTab({ id, waiting = false, onOpen, children }: { id: StartRowId; waiting?: boolean; onOpen: (id: StartRowId) => void; children: ReactNode }) {
  return <Button variant={waiting ? 'outline' : 'ghost'} size="sm" data-testid={`harness-start-open-${id}`} onClick={() => onOpen(id)}>{children}</Button>;
}

/** When a person needs Harness, one row per problem, each with what is true of this repository now. */
export function StartRows({ headingId, heading, headingPress = null, rows }: { headingId: string; heading: ReactNode | null; headingPress?: ReactNode; rows: readonly StartRow[] }) {
  const t = useTranslations('harnessStart');
  return (
    <section aria-labelledby={headingId}>
      {heading === null ? null : (
        <div className="flex min-h-8 items-center justify-between gap-4 pb-2">
          <h3 id={headingId} className="text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{heading}</h3>
          {headingPress}
        </div>
      )}
      <ul className={cn(COLUMNS, 'border-t border-[color:var(--color-border-strong)]')}>
        {rows.map(({ id, answer, second, isFault = false, press }) => (
          <li key={id} data-start-row={id} data-fault={isFault || undefined} className="col-span-full grid min-h-15 grid-cols-subgrid items-center border-b border-[color:var(--color-divider)] py-2">
            <span className="text-pretty text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t(`when.${id}`)}</span>
            <span className="flex min-w-0 flex-col @min-[75rem]/harness:contents">
              <span className="flex min-w-0 items-baseline gap-2 text-body tabular-nums text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">
                {isFault ? <span aria-hidden className="size-2 shrink-0 rotate-45 self-center bg-[color:var(--color-status-warning)]" /> : null}
                <span className="min-w-0 text-pretty">{answer}</span>
              </span>
              <span className="min-w-0 text-pretty text-body tabular-nums text-[color:var(--color-text-tertiary)] empty:hidden [overflow-wrap:anywhere] @min-[75rem]/harness:empty:block">{second}</span>
            </span>
            <span className="flex justify-end">{press}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
