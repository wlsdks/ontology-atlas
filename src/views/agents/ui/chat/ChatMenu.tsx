import { MoreHorizontal } from 'lucide-react';

import { useDismissibleMenu } from '@/shared/lib/overlays/use-dismissible-menu';
import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui/control-class';
import { menuRow, menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** What is rarely wanted of a row, one press away at its right edge. */
export function ChatMenu({ label, item, itemTestId, disabled, onChoose }: { label: string; item: string; itemTestId: string; disabled: boolean; onChoose: () => void }) {
  const { open, setOpen, ref } = useDismissibleMenu({ closeOnFocusAway: true });
  return (
    // The gap before a menu is wider than between presses, so it is not read as one of them.
    <div ref={ref} className="relative -my-0.5 xl:ml-2">
      <button
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="agents-chat-menu"
        disabled={disabled}
        onClick={() => setOpen(!open)}
        // The column keeps its width and its glyph ends on the right edge, with the words above and below it.
        className={controlClass({ shape: 'icon', size: 'sm', active: open, hoverInk: 'strong', hoverSurface: 'lift', className: 'translate-x-2' })}
      >
        <MoreHorizontal size={ICON_SIZE.sm} aria-hidden />
      </button>
      {open ? (
        <div role="menu" aria-label={label} className={cn(menuSurface('app'), 'absolute top-full right-0 z-10 mt-1 w-max min-w-40')}>
          <button
            type="button"
            role="menuitem"
            // The menu holds this one press, so the keyboard lands on it.
            autoFocus
            data-testid={itemTestId}
            onClick={() => {
              setOpen(false);
              onChoose();
            }}
            className={menuRow('app')}
          >
            {item}
          </button>
        </div>
      ) : null}
    </div>
  );
}
