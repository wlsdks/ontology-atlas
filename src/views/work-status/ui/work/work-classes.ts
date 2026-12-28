import { cn } from '@/shared/lib/cn';
import { menuSurface } from '@/shared/ui/surfaces/menu-surface';

export const FOCUS_CLASS = 'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
/**
 * A row of the list. The one that is open takes the ground of what it opened and runs into it, so its right
 * end is the pane's: `rowPressClass` keeps the words where they stood.
 */
export const rowClass = (isOpen: boolean, waits = false) =>
  cn('ml-2 rounded-card transition-colors', isOpen ? 'rounded-r-none bg-[color:var(--color-canvas)]' : cn('mr-2 hover:bg-[color:var(--color-overlay-2)]', waits && 'bg-[color:var(--color-amber-source-a06)]'));
export const rowPressClass = (isOpen: boolean) => cn('w-full rounded-[inherit] pl-2 text-left', isOpen ? 'pr-4' : 'pr-2', FOCUS_CLASS);
/** A menu or a question that hangs from a name in the title bar or in a panel's head. */
export const HANGING_CLASS = cn(menuSurface('app'), 'absolute z-10 w-76 border-[color:var(--color-border-strong)] bg-[color:var(--color-frame)]');
