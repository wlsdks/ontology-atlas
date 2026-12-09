import type { ReactNode, Ref } from 'react';

import { cn } from '@/shared/lib/cn';

import { StateMark, type StateShape } from '@/shared/ui/marks/state-mark';
import styles from './unknowns-pipeline.module.css';

/** Past this many marks a bin counts the rest, so a folder of thousands draws a bounded row. */
const MARKS_SHOWN = 48;

/**
 * Where lines go after the agent: a shape, a name and a count, then one mark per line, the marks
 * the last turn put there ringed. Pressing its head lists its lines; a bin with no list has none.
 */
export function OutcomeBin({
  figure,
  shape,
  label,
  count,
  marks,
  freshMarks,
  selected,
  onSelect,
  zero,
  empty,
  children,
  binRef,
}: {
  figure: string;
  shape: StateShape;
  label: string;
  /** The count shown; a dash before any turn for the settled bin. */
  count: number | string;
  /** Marks drawn; `freshMarks` of them, the last, are ringed. */
  marks: number;
  freshMarks: number;
  selected: boolean;
  onSelect: (() => void) | null;
  zero: boolean;
  /** Said in place of the marks when there are none. */
  empty?: string;
  children?: ReactNode;
  binRef: Ref<HTMLDivElement>;
}) {
  const shown = Math.min(marks, MARKS_SHOWN);
  const freshFrom = shown - Math.min(freshMarks, shown);
  const head = (
    <>
      <StateMark shape={shape} size={13} />
      <span className={cn('min-w-0 truncate text-body leading-body', marks > 0 || typeof count === 'number' && count > 0 ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)]')}>
        {label}
      </span>
      <span className="ml-auto flex-none font-mono text-body leading-body font-[var(--font-weight-strong)] tabular-nums text-[color:var(--color-text-primary)]">{count}</span>
    </>
  );
  return (
    <div
      ref={binRef}
      data-testid="unknowns-bin"
      data-figure={figure}
      data-selected={selected}
      data-zero={zero}
      className={styles.bin}
    >
      {onSelect ? (
        <button
          type="button"
          data-testid={`unknowns-figure-${figure}`}
          data-count={count}
          aria-pressed={selected}
          onClick={onSelect}
          className={cn(styles.binHead, 'atlas-touch-floor')}
        >
          {head}
        </button>
      ) : (
        <div className={styles.binHead}>{head}</div>
      )}
      {marks > 0 || empty ? (
        <div className={styles.marks}>
          {marks > 0 ? (
            <>
              {Array.from({ length: shown }, (_, index) => (
                <span key={index} data-fresh={index >= freshFrom} className={styles.mark}>
                  <StateMark shape={shape} size={9} />
                </span>
              ))}
              {marks > shown ? <span className="font-mono text-caption leading-caption tabular-nums text-[color:var(--color-text-quaternary)]">+{marks - shown}</span> : null}
            </>
          ) : (
            <span className="text-caption leading-caption text-[color:var(--color-text-quaternary)]">{empty}</span>
          )}
        </div>
      ) : null}
      {children}
    </div>
  );
}
