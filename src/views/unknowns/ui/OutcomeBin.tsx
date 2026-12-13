import type { ReactNode, Ref } from 'react';

import { cn } from '@/shared/lib/cn';
import { authoredWords } from '@/shared/lib/concept-display/authored-text';
import { AuthoredText } from '@/shared/ui/authored-text/authored-text';

import { StateMark, type StateShape } from '@/shared/ui/marks/state-mark';
import styles from './unknowns-pipeline.module.css';

/** The line a bin shows for itself: the first in its list, or the first the last turn wrote there. */
export interface BinItem {
  concept: string;
  statement: string;
  /** The last turn wrote it; ringed. */
  fresh: boolean;
}

/**
 * Where lines go after the agent: a shape, a name and a count, then the bin's first line, so each
 * bin says what it holds at a glance. Pressing its head lists its lines; a bin with no list has none.
 */
export function OutcomeBin({
  figure,
  shape,
  label,
  count,
  item,
  note,
  selected,
  onSelect,
  children,
  binRef,
}: {
  figure: string;
  shape: StateShape;
  label: string;
  count: number;
  item: BinItem | null;
  /** Said in place of an item when the bin shows none. */
  note: string;
  selected: boolean;
  onSelect: (() => void) | null;
  children?: ReactNode;
  binRef: Ref<HTMLDivElement>;
}) {
  const head = (
    <>
      <StateMark shape={shape} size={13} />
      <span className={cn('min-w-0 truncate text-body leading-body', count > 0 ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)]')}>
        {label}
      </span>
      <span className={cn('ml-auto flex-none font-mono text-body leading-body font-[var(--font-weight-strong)] tabular-nums', count > 0 ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-quaternary)]')}>{count}</span>
    </>
  );
  return (
    <div
      ref={binRef}
      data-testid="unknowns-bin"
      data-figure={figure}
      data-selected={selected}
      data-zero={count === 0}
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
      {item ? (
        <p data-testid="unknowns-bin-item" className={styles.binItem} title={`${item.concept} · ${authoredWords(item.statement)}`}>
          <span data-fresh={item.fresh} className={styles.mark}>
            <StateMark shape={shape} size={9} />
          </span>
          <span className="min-w-0 truncate">
            <span className="text-[color:var(--color-text-secondary)]">{item.concept}</span>
            {item.statement ? <span className="text-[color:var(--color-text-tertiary)]"> · <AuthoredText text={item.statement} codeClassName="font-mono" /></span> : null}
          </span>
        </p>
      ) : (
        <p data-testid="unknowns-bin-note" className={cn(styles.binItem, 'text-[color:var(--color-text-quaternary)]')}>{note}</p>
      )}
      {children}
    </div>
  );
}
