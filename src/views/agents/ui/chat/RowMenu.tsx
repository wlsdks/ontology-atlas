import { Fragment, useRef, type KeyboardEvent } from 'react';
import { MoreHorizontal } from 'lucide-react';

import { cn } from '@/shared/lib/cn';
import { menuItemForKey } from '@/shared/lib/keyboard/menu-keys';
import { useDismissibleMenu } from '@/shared/lib/overlays/use-dismissible-menu';
import { controlClass } from '@/shared/ui/control-class';
import { menuRow, menuRule, menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

export interface RowMenuItem {
  label: string;
  testId: string;
  /** A line above it, for what takes something away. */
  apart?: boolean;
  onChoose: () => void;
}

/** What is rarely wanted of a row, one press away at the plate's right edge. */
export function RowMenu({ label, items, testId, disabled = false }: { label: string; items: readonly RowMenuItem[]; testId: string; disabled?: boolean }) {
  const { open, setOpen, ref } = useDismissibleMenu({ closeOnFocusAway: true });
  const menu = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const onKeyDown = (event: KeyboardEvent) => {
    const item = open ? menuItemForKey(menu.current, event.key) : null;
    if (!item) return;
    event.preventDefault();
    item.focus();
  };
  return (
    <div ref={ref} className="relative -my-0.5" onKeyDown={onKeyDown}>
      <button
        ref={opener}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid={testId}
        disabled={disabled}
        onClick={() => setOpen(!open)}
        // The column keeps its width and its glyph ends on the right edge, with the words above and below it.
        className={controlClass({ shape: 'icon', size: 'sm', active: open, hoverInk: 'strong', hoverSurface: 'lift', className: 'translate-x-2' })}
      >
        <MoreHorizontal size={ICON_SIZE.sm} aria-hidden />
      </button>
      {open ? (
        <div ref={menu} role="menu" aria-label={label} className={cn(menuSurface('raised'), 'absolute top-full right-0 z-10 mt-1.5 w-max min-w-44')}>
          {items.map((item, index) => (
            <Fragment key={item.testId}>
              {item.apart ? <div role="separator" className={menuRule('app')} /> : null}
              <button
                type="button"
                role="menuitem"
                autoFocus={index === 0}
                data-testid={item.testId}
                onClick={() => {
                  // The item goes with the menu; a dialog it opens gives the keyboard back to what stays.
                  opener.current?.focus({ preventScroll: true });
                  setOpen(false);
                  item.onChoose();
                }}
                className={menuRow('app')}
              >
                {item.label}
              </button>
            </Fragment>
          ))}
        </div>
      ) : null}
    </div>
  );
}
