import { Fragment, useEffect, useRef, type ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

import { menuRow, menuRule } from '../surfaces/menu-surface';
import { SheetOptions, SheetOverBox } from './sheet-over-box';

export interface TypedSheetProps {
  /** Of the list; a row has `typedRowId` for its own. */
  id: string;
  testId: string;
  open: boolean;
  label: string;
  /** What the keys do. */
  foot: string;
  rows: readonly { name: string; words: ReactNode; isRuledBefore?: boolean }[];
  /** The one Enter takes. */
  active: string | null;
  onPick: (name: string) => void;
}

export const typedRowId = (listId: string, name: string): string => `${listId}-${name}`;

/** What fits the word that is being typed. The keyboard stays in the message box, which moves `active`. */
export function TypedSheet({ id, testId, open, label, foot, rows, active, onPick }: TypedSheetProps) {
  const activeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (open) activeRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active]);
  return (
    <SheetOverBox open={open} testId={testId}>
      {/* The label's line and eight and a half rows, so that more of them are seen to follow. */}
      <SheetOptions id={id} aria-label={label} className="max-h-76">
        <div aria-hidden className="sticky top-0 z-10 flex h-8 items-center bg-[color:var(--color-frame)] px-2.5 text-label leading-label text-[color:var(--color-text-tertiary)]">{label}</div>
        {rows.map(({ name, words, isRuledBefore = false }) => (
          <Fragment key={name}>
            {isRuledBefore ? <div aria-hidden className={menuRule('app')} /> : null}
            <button
              ref={name === active ? activeRef : undefined}
              id={typedRowId(id, name)}
              type="button"
              role="option"
              aria-selected={name === active}
              tabIndex={-1}
              // The keyboard stays in the message box.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onPick(name)}
              // Clear of the label's line above and of the fade below when the arrows bring it into sight.
              className={cn(menuRow('app', { active: name === active }), 'scroll-mb-8 scroll-mt-9')}
            >
              {words}
            </button>
          </Fragment>
        ))}
      </SheetOptions>
      <div aria-hidden className={menuRule('app')} />
      <p className="shrink-0 break-keep px-2.5 py-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">{foot}</p>
    </SheetOverBox>
  );
}
