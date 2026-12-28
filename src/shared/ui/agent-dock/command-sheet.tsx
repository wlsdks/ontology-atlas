import { Fragment, useEffect, useRef } from 'react';

import { cn } from '@/shared/lib/cn';

import { menuRow, menuRule } from '../surfaces/menu-surface';
import { SheetOptions, SheetOverBox } from './sheet-over-box';

export interface CommandSheetProps {
  /** Of the list; the row of a command has `commandRowId` for its own. */
  id: string;
  open: boolean;
  label: string;
  /** What the keys do, and where the answer of a command shows. */
  foot: string;
  commands: readonly { name: string; what: string }[];
  /** The one Enter runs. */
  active: string | null;
  /** Where another kind begins, after a rule. */
  ruledBefore: string | null;
  onRun: (name: string) => void;
}

export const commandRowId = (listId: string, name: string): string => `${listId}-${name}`;

/** The commands that fit what is typed after a `/`. The keyboard stays in the message box, which moves `active`. */
export function CommandSheet({ id, open, label, foot, commands, active, ruledBefore, onRun }: CommandSheetProps) {
  const activeRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (open) activeRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active]);
  return (
    <SheetOverBox open={open} testId="talk-commands">
      {/* The label's line and eight and a half rows, so that more of them are seen to follow. */}
      <SheetOptions id={id} aria-label={label} className="max-h-76">
        <div aria-hidden className="sticky top-0 z-10 flex h-8 items-center bg-[color:var(--color-frame)] px-2.5 text-label leading-label text-[color:var(--color-text-tertiary)]">{label}</div>
        {commands.map(({ name, what }) => (
          <Fragment key={name}>
            {name === ruledBefore ? <div aria-hidden className={menuRule('app')} /> : null}
            <button
              ref={name === active ? activeRef : undefined}
              id={commandRowId(id, name)}
              type="button"
              role="option"
              aria-selected={name === active}
              tabIndex={-1}
              // The keyboard stays in the message box.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onRun(name)}
              // Clear of the label's line above and of the fade below when the arrows bring it into sight.
              className={cn(menuRow('app', { active: name === active }), 'scroll-mb-8 scroll-mt-9')}
            >
              <span title={name} className="min-w-22 max-w-3/5 shrink-0 truncate font-mono text-code text-[color:var(--color-text-primary)]">{`/${name}`}</span>
              {what ? <span title={what} className="min-w-0 truncate text-body font-normal text-[color:var(--color-text-tertiary)]">{what}</span> : null}
            </button>
          </Fragment>
        ))}
      </SheetOptions>
      <div aria-hidden className={menuRule('app')} />
      <p className="shrink-0 break-keep px-2.5 py-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">{foot}</p>
    </SheetOverBox>
  );
}
