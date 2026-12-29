import { useId, type ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import { RowButton, RowDisclosure } from '@/shared/ui';

import { CELL_GAP } from './checks-columns';

/** Built only while the disclosure draws it, so a closed row costs its cells alone. */
function Drawn({ render }: { render: () => ReactNode }) {
  return render();
}

/** What a section hands each of its rows about the one open row and the one Tab reaches. */
export interface RowControl {
  openKey: string | null;
  focusKey: string | null;
  onToggle: (key: string) => void;
}

/**
 * One row of a stage's section: a press opens its facts in place, on a surface that stands past the
 * column at both sides. The open row lies inside a `[data-open]` item, which Escape looks for.
 */
export function OpeningRow({
  rowKey,
  kind,
  columns,
  control,
  title,
  cells,
  facts,
}: {
  rowKey: string;
  kind: string;
  columns: string;
  control: RowControl;
  title?: string;
  cells: ReactNode;
  facts: () => ReactNode;
}) {
  const factsId = useId();
  const open = control.openKey === rowKey;
  return (
    <li
      data-open={open || undefined}
      className={cn(
        'relative -mx-3 rounded-card transition-colors duration-[var(--motion-base)]',
        'before:pointer-events-none before:absolute before:inset-x-3 before:top-0 before:h-px before:bg-[color:var(--color-border-soft)]',
        'data-open:before:hidden [[data-open]+&]:before:hidden',
        open && 'bg-[color:var(--color-overlay-2)]',
      )}
    >
      <RowButton
        aria-expanded={open}
        aria-controls={factsId}
        tabIndex={rowKey === control.focusKey ? 0 : -1}
        data-option-key={rowKey}
        data-checks-row={kind}
        hoverSurface={open ? 'none' : 'lift'}
        title={title}
        onClick={() => control.onToggle(rowKey)}
        className={cn('grid min-h-[2.375rem] items-baseline rounded-card px-3 pt-2.5 pb-2 text-body', CELL_GAP, columns)}
      >
        {cells}
      </RowButton>
      <RowDisclosure open={open} id={factsId} className="px-3 pt-1.5 pb-3">
        <Drawn render={facts} />
      </RowDisclosure>
    </li>
  );
}
