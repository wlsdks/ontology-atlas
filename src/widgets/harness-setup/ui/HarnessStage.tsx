import { useEffect, useState, type ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

import type { ProblemKinds } from '../lib/file-marks';
import { STAGE_CELL_COLUMNS } from '../lib/loop-layout';
import type { SetupProblem } from '../model/harness-setup';
import type { SetupArea } from './HarnessItemList';
import { HarnessStageCell } from './HarnessStageCell';
import type { TranslateFn } from './harness-setup-item';


/** `◇ n`: the stage holds problems; a press selects the first of them. */
function ProblemBadge({ problem, count, onShow, t }: { problem: SetupProblem; count: number; onShow: () => void; t: TranslateFn }) {
  return (
    <button
      type="button"
      data-harness-problem={problem.kind}
      data-harness-problem-count={count}
      aria-label={t('loop.showProblem', { count })}
      title={problem.kind === 'hook-missing' ? t('problemHookMissing', { path: problem.path }) : undefined}
      onClick={onShow}
      className="inline-flex h-5 items-center gap-1 rounded-micro bg-[color:var(--color-amber-source-a08)] px-1.5 text-label tabular-nums text-[color:var(--color-amber-source-text-a95)] transition-[background-color] hover:bg-[color:var(--color-amber-source-a12)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
    >
      <span aria-hidden className="size-[7px] rotate-45 border-[1.5px] border-[color:var(--color-amber-source-a90)]" />
      <span aria-hidden>{count}</span>
    </button>
  );
}

/**
 * One stage of the loop: its name and one line (the arrows between stages carry their order), its total,
 * a problem badge when it holds one, and its categories as cells; the kinds the repository has none
 * of are named once, in one quiet line in the cells' free slots. A stage holding a problem settles its border to
 * amber once it is drawn.
 */
export function HarnessStage({
  area,
  compact,
  selectedKey,
  problemKinds,
  lead,
  onSelect,
  onShowProblem,
  t,
}: {
  area: SetupArea;
  compact: boolean;
  selectedKey: string | null;
  problemKinds: ProblemKinds;
  /** Drawn above the cells, across them: Context's session-start meters. */
  lead?: ReactNode;
  onSelect: (key: string) => void;
  onShowProblem: () => void;
  t: TranslateFn;
}) {
  const headingId = `harness-stage-${area.id}`;
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const warned = drawn && area.problems > 0;
  const every = [...area.categories, ...area.aside];
  const cells = every.filter((category) => !category.absent);
  /* Kinds of file the repository has none of, under any filter: one quiet line, not a row of empty cells. */
  const absent = every.filter((category) => category.absent);
  const absentLine = absent.length > 0 ? t('loop.absent', { names: absent.map((category) => t(`groups.${category.id}`)).join(' · ') }) : null;
  const columns = STAGE_CELL_COLUMNS[area.id];
  const absentSpan = cells.length % columns === 0 ? columns : columns - (cells.length % columns);
  return (
    <section
      aria-labelledby={headingId}
      data-harness-stage={area.id}
      data-harness-section={area.id}
      className={cn(
        'flex min-w-0 flex-col gap-3 rounded-panel border bg-[color:var(--color-panel)] px-3.5 pb-3 pt-3.5',
        'transition-[border-color] duration-[var(--motion-settle)] ease-[var(--motion-ease)] motion-reduce:transition-none',
        warned ? 'border-[color:var(--color-amber-source-a35)]' : 'border-[color:var(--color-border-soft)]',
      )}
    >
      <header className="flex min-w-0 items-start gap-2.5">
        <div className="min-w-0 flex-1">
          <h2 id={headingId} className="truncate text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
            {t(`sections.${area.id}.title`)}
          </h2>
          {compact ? null : <p className="text-pretty text-label text-[color:var(--color-text-tertiary)]">{t(`sections.${area.id}.caption`)}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {area.firstProblem ? <ProblemBadge problem={area.firstProblem} count={area.problems} onShow={onShowProblem} t={t} /> : null}
          <span
            data-harness-section-total
            className={cn(
              'font-[var(--font-weight-emphasis)] tabular-nums text-[color:var(--color-text-primary)]',
              compact ? 'text-title' : 'text-display',
            )}
          >
            <span aria-hidden>{area.total}</span>
            <span className="sr-only">{t('sectionTotal', { count: area.total })}</span>
          </span>
        </div>
      </header>
      {lead}
      <ul
        role="listbox"
        aria-labelledby={headingId}
        className="grid content-start gap-1.5"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {cells.map((category) => (
          <HarnessStageCell
            key={category.key}
            category={category}
            problemKinds={problemKinds}
            selected={category.key === selectedKey}
            focusable={category.key === selectedKey}
            compact={compact}
            onSelect={onSelect}
            t={t}
          />
        ))}
        {absentLine ? (
          /* Drawn in the cells' free slots, so naming the missing kinds adds no row; read once, from the line after the list. */
          <li
            role="none"
            data-harness-absent
            className="flex min-w-0 items-center px-2.5 text-label text-[color:var(--color-text-tertiary)]"
            style={{ gridColumn: `span ${absentSpan}` }}
          >
            <span aria-hidden className="truncate">
              {absentLine}
            </span>
          </li>
        ) : null}
      </ul>
      {absentLine ? <p className="sr-only">{absentLine}</p> : null}
    </section>
  );
}
