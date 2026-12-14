import { useId } from 'react';

import type { ComparedBranch, UntriedPair } from '@/shared/lib/harness-conflicts/tauri-harness-conflicts';
import { cn } from '@/shared/lib/cn';
import { StateDot } from '@/shared/ui/measure';

import { toolLabel, type ConflictsT } from './conflict-text';

const TERTIARY = 'text-label text-[color:var(--color-text-tertiary)]';
/** Branch and folder, who works there, how far it went: one column each from 1040px, stacked below. */
const ROW_COLUMNS = 'grid gap-x-6 gap-y-1 min-[1040px]:grid-cols-[minmax(0,1fr)_minmax(9rem,auto)_minmax(9rem,auto)] min-[1040px]:items-baseline';

/** True when the read left the branch's pair with the base untried, so it holds no verdict on it. */
function untriedWithBase(branch: string, base: string, untried: readonly UntriedPair[]): boolean {
  return untried.some((pair) => (pair.a === branch && pair.b === base) || (pair.a === base && pair.b === branch));
}

/**
 * The branches a read compared when none collides: who works where, and that each merges cleanly
 * with the base, or that its pair with the base was not compared. A row is a fact, not a choice, so
 * none is selectable and every row keeps the secondary ink.
 */
export function ComparedBranches({
  branches,
  base,
  untried,
  t,
}: {
  branches: readonly ComparedBranch[];
  base: string;
  untried: readonly UntriedPair[];
  t: ConflictsT;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} data-testid="harness-conflicts-compared" className="flex flex-col">
      <h3
        id={headingId}
        className="flex items-baseline border-b border-[color:var(--color-border-strong)] px-2.5 pb-2 text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]"
      >
        {t('compared.title')}
        <span className="ml-2 tabular-nums text-[color:var(--color-text-tertiary)]">{branches.length}</span>
      </h3>
      <ul className="flex flex-col">
        {branches.map((row) => (
          <li key={row.branch} data-testid="harness-conflicts-compared-row" data-branch={row.branch} className={cn(ROW_COLUMNS, 'border-b border-[color:var(--color-border-soft)] px-2.5 py-2.5')}>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="font-mono text-body text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">{row.branch}</span>
              {row.path ? <span className={cn(TERTIARY, 'font-mono [overflow-wrap:anywhere]')}>{row.path}</span> : null}
            </span>
            <span className="text-body text-[color:var(--color-text-secondary)]">
              {row.agent ? <StateDot tone="live">{t('holder.live', { tool: toolLabel(row.agent) })}</StateDot> : null}
            </span>
            <span className="flex flex-col gap-0.5 min-[1040px]:items-end">
              <span className="text-body text-[color:var(--color-text-secondary)]">
                {t(untriedWithBase(row.branch, base, untried) ? 'compared.notCompared' : 'compared.clean', { base })}
              </span>
              {row.ahead !== null ? <span className={cn(TERTIARY, 'tabular-nums')}>{t('compared.ahead', { count: row.ahead })}</span> : null}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
